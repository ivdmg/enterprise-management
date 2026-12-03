import uuid
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import func, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.deps import get_current_user
from app.core.config import settings
from app.core.database import get_db
from app.models.alert import SystemAlert
from app.models.enums import TaskPriority, TaskStatus, UserRole
from app.models.file import UploadedFile
from app.models.task import OperationalTask
from app.models.user import User
from app.schemas.common import MetaModel, ResponseEnvelope
from app.schemas.tasks import (
    CreateTaskRequest,
    TaskItemResponse,
    UpdateTaskStatusRequest,
    UpdateTaskStatusResponse,
)
from app.services.audit import record_audit_log
from app.services.task_sheets import effective_task_status, lock_task_sheets, queue_sheet_status, task_today

router = APIRouter(prefix="/tasks", tags=["Operational Tasks & Smart Register"])
ROLE_IDS = {"Гендиректор":"ceo", "Замгендиректора":"coo", "Тендерщик":"tender", "Инженер":"engineer",
    "Диспетчер":"dispatcher", "Менеджер":"manager", "Юрист":"lawyer", "Закупщик":"procurement", "Бухгалтер":"accountant"}


def map_task_to_response(task: OperationalTask, today: date, deliveries: dict[str, str] | None = None) -> TaskItemResponse:
    days_rem = None
    days_overdue = None
    is_urgent = task.priority in (TaskPriority.URGENT, TaskPriority.HIGH)

    if task.due_date:
        diff = (task.due_date - today).days
        if diff < 0:
            days_overdue = abs(diff)
            days_rem = 0
            is_urgent = True
        else:
            days_overdue = 0
            days_rem = diff
            if diff <= 5:
                is_urgent = True

    p1 = getattr(task, "estimated_penalty_amount", None) or Decimal("0.00")
    p2 = getattr(task, "penalty_amount", None) or Decimal("0.00")
    risk_amount = max(p1, p2)

    source = "accounting" if task.file_id else "manual"
    source_label = "Бухгалтерия (1С)" if task.file_id else "Операционный реестр"
    if getattr(task, "file", None) and task.file.google_drive_id:
        source = "drive_sync"
        source_label = "Google Диск"
    sheet_managed = bool(task.sheet_task_id and not task.sheet_task_id.upper().startswith("APP-"))
    if sheet_managed:
        source, source_label = "drive_sync", "Google Таблицы"
    deliveries = deliveries or {}
    doc_name = task.file.original_name if getattr(task, "file", None) else None

    return TaskItemResponse(
        id=str(task.id),
        task_title=task.task_title,
        staff_id=task.staff_id,
        telegram_delivery_status=deliveries.get("telegram"),
        sheet_delivery_status=deliveries.get("sheets"),
        sheet_managed=sheet_managed,
        description=task.description,
        related_contract=task.related_contract,
        responsible_role=ROLE_IDS.get(task.responsible_role, task.responsible_role) or "manager",
        responsible_person=task.responsible_person or "Не назначен",
        due_date=task.due_date.isoformat() if task.due_date else None,
        days_remaining=days_rem,
        days_overdue=days_overdue,
        is_urgent=is_urgent,
        source=source,
        source_label=source_label,
        status=effective_task_status(task.status, task.due_date, today).value,
        priority=task.priority.value,
        estimated_penalty_amount=p1,
        penalty_amount=p2,
        risk_amount=risk_amount,
        document_name=doc_name,
        google_drive_link=task.google_drive_link,
        file_id=str(task.file_id) if task.file_id else None,
        created_at=task.created_at,
    )


@router.post("", status_code=status.HTTP_201_CREATED, response_model=ResponseEnvelope[TaskItemResponse])
async def create_task(
    payload: CreateTaskRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
) -> ResponseEnvelope[TaskItemResponse]:
    fields = payload.model_dump()
    staff = None
    if payload.staff_id:
        if current_user.role not in (UserRole.ADMIN, UserRole.MANAGER):
            raise HTTPException(403, "Назначать поручения сотрудникам может руководитель")
        staff = (await db.execute(text("""
            SELECT name,role,telegram_chat_id FROM task_staff
            WHERE company_id=:company AND id=:staff AND active
            FOR SHARE
        """), {"company": current_user.company_id, "staff": payload.staff_id})).mappings().one_or_none()
        if staff is None:
            raise HTTPException(422, "Выберите действующего сотрудника своей организации")
        fields.update(responsible_person=staff["name"], responsible_role=staff["role"])
    elif not payload.responsible_person:
        raise HTTPException(422, "Укажите ответственного")

    if fields["responsible_role"] and fields["responsible_role"] not in ROLE_IDS.values():
        raise HTTPException(422, "Неизвестная роль исполнителя")

    today = task_today()
    task = OperationalTask(
        id=uuid.uuid4(), company_id=current_user.company_id, file=None,
        status=effective_task_status(TaskStatus.IN_PROGRESS, payload.due_date, today), **fields,
    )
    deliveries = {}
    if staff and settings.TASK_SHEETS_COMPANY_ID == current_user.company_id:
        task.sheet_task_id = f"APP-{task.id}"
        deliveries["sheets"] = "pending"
    if staff and settings.TASK_TELEGRAM_ENABLED:
        deliveries["telegram"] = "pending" if staff["telegram_chat_id"] else "waiting_link"
    db.add(task)
    await db.flush()
    for kind, delivery_status in deliveries.items():
        await db.execute(text("""
            INSERT INTO task_delivery (company_id,task_id,kind,status)
            VALUES (:company,:task,:kind,:status)
        """), {"company": task.company_id, "task": task.id, "kind": kind, "status": delivery_status})
    await record_audit_log(
        db, current_user.company_id, "task", task.id, None, task.status.value, current_user.id,
        action="created",
    )
    return ResponseEnvelope.ok(map_task_to_response(task, today, deliveries))



@router.get(
    "",
    status_code=status.HTTP_200_OK,
    response_model=ResponseEnvelope[List[TaskItemResponse]],
    summary="Реестр операционных задач с фильтрацией по ролям и срочности (BE-5.2)",
)
@router.get(
    "/operational",
    status_code=status.HTTP_200_OK,
    response_model=ResponseEnvelope[List[TaskItemResponse]],
    summary="Алиас реестра операционных задач",
    include_in_schema=False,
)
async def list_operational_tasks(
    task_id: uuid.UUID | None = Query(None),
    role: Optional[str] = Query(None, description="Фильтрация по роли исполнителя"),
    status_filter: Optional[str] = Query(None, alias="status", description="Фильтрация по статусу исполнения"),
    urgent: Optional[bool] = Query(None, description="Фильтрация срочных задач (дедлайн <= 5 дней)"),
    urgent_only: Optional[bool] = Query(None, description="Алиас для urgent"),
    source: Optional[str] = Query(None, description="Источник: accounting | legal | pto | manual"),
    page: int = Query(1, ge=1),
    limit: int = Query(50, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
) -> ResponseEnvelope[List[TaskItemResponse]]:
    """
    BE-5.2: Returns filtered operational tasks for current company tenant:
    - Filters by role (manager, accountant, etc.)
    - Filters by status (pending, in_progress, completed, overdue)
    - Filters urgent tasks (due_date <= 5 days or urgent priority)
    - Includes risk penalty amount and google_drive_link.
    """
    today = task_today()
    is_urgent_filter = urgent if urgent is not None else urgent_only

    base_q = (
        select(OperationalTask)
        .options(selectinload(OperationalTask.file))
        .where(
            OperationalTask.company_id == current_user.company_id,
            OperationalTask.deleted_at.is_(None),
        )
    )

    if task_id:
        base_q = base_q.where(OperationalTask.id == task_id)

    if role and role.lower() != "all":
        aliases = [role.lower().strip()] + [key.lower() for key, value in ROLE_IDS.items() if value == role.lower().strip()]
        base_q = base_q.where(func.lower(OperationalTask.responsible_role).in_(aliases))

    if status_filter:
        s_norm = status_filter.lower().strip()
        if s_norm in ("completed", "approved_closed"):
            base_q = base_q.where(OperationalTask.status == TaskStatus.COMPLETED)
        elif s_norm in ("pending", "transferred_to_manager", "in_progress"):
            base_q = base_q.where(OperationalTask.status.not_in([TaskStatus.COMPLETED, TaskStatus.OVERDUE]),
                                  or_(OperationalTask.due_date.is_(None), OperationalTask.due_date >= today))
        elif s_norm == "overdue":
            base_q = base_q.where(OperationalTask.status != TaskStatus.COMPLETED,
                                  or_(OperationalTask.status == TaskStatus.OVERDUE, OperationalTask.due_date < today))

    if source:
        if source == "accounting":
            base_q = base_q.where(OperationalTask.file_id.is_not(None))
        elif source == "manual":
            base_q = base_q.where(OperationalTask.file_id.is_(None))

    if is_urgent_filter:
        # 5-day rule or URGENT priority
        base_q = base_q.where(
            or_(
                OperationalTask.priority.in_([TaskPriority.URGENT, TaskPriority.HIGH]),
                OperationalTask.due_date <= today + timedelta(days=5),
            )
        )

    # Count
    total_q = select(func.count()).select_from(base_q.subquery())
    total_items = (await db.execute(total_q)).scalar_one()

    # Query items ordered by due date ascending, then creation date descending
    query = (
        base_q.order_by(
            OperationalTask.due_date.asc().nulls_last(),
            OperationalTask.created_at.desc(),
            OperationalTask.id,
        )
        .offset((page - 1) * limit)
        .limit(limit)
    )
    res = await db.execute(query)
    tasks = res.scalars().all()

    deliveries = {}
    task_ids = [task.id for task in tasks if task.staff_id or task.sheet_task_id]
    if task_ids:
        rows = (await db.execute(text("""
            SELECT task_id,kind,status FROM task_delivery
            WHERE company_id=:company AND task_id=ANY(CAST(:ids AS uuid[]))
        """), {"company": current_user.company_id, "ids": task_ids})).mappings()
        for row in rows:
            deliveries.setdefault(row["task_id"], {})[row["kind"]] = row["status"]

    items = [map_task_to_response(task, today, deliveries.get(task.id)) for task in tasks]
    total_pages = (total_items + limit - 1) // limit if limit else 1
    meta = MetaModel(
        page=page,
        limit=limit,
        total_items=total_items,
        total_pages=total_pages,
    )
    return ResponseEnvelope.ok(items, meta=meta)


@router.get("/sheet-source", response_model=ResponseEnvelope[dict[str, str | None]])
async def task_sheet_source(current_user: User = Depends(get_current_user)):
    workbook = settings.TASK_SHEETS_SPREADSHEET_ID
    url = (f"https://docs.google.com/spreadsheets/d/{workbook}/edit"
           if workbook and settings.TASK_SHEETS_COMPANY_ID == current_user.company_id else None)
    return ResponseEnvelope.ok({"url": url})


@router.patch(
    "/{task_id}/status",
    status_code=status.HTTP_200_OK,
    response_model=ResponseEnvelope[UpdateTaskStatusResponse],
    summary="Быстрая смена статуса операционной задачи в 1 клик (BE-5.3)",
)
async def update_task_status(
    task_id: uuid.UUID,
    payload: UpdateTaskStatusRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
) -> ResponseEnvelope[UpdateTaskStatusResponse]:
    """
    BE-5.3: 1-click status update by project manager:
    Accepts: 'pending' | 'in_progress' | 'completed' | 'approved_closed' | 'transferred_to_manager'.
    If status transitions to completed/approved_closed, automatically resolves linked system alerts.
    BE-5.1: Logs status transition to audit_logs.
    """
    sheets_configured = settings.TASK_SHEETS_COMPANY_ID == current_user.company_id
    if sheets_configured:
        await lock_task_sheets(db, current_user.company_id, wait=True)
    query = select(OperationalTask).where(
        OperationalTask.id == task_id,
        OperationalTask.company_id == current_user.company_id,
        OperationalTask.deleted_at.is_(None),
    )
    res = await db.execute(query)
    task = res.scalar_one_or_none()
    if not task:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Задача не найдена в вашей организации",
        )

    if task.sheet_task_id:
        if current_user.role not in (UserRole.ADMIN, UserRole.MANAGER):
            raise HTTPException(403, "Изменять статус поручения в Google Таблице может руководитель")
        if not sheets_configured:
            raise HTTPException(409, "Для организации не настроена синхронизация поручений с Google Таблицей")

    norm_status = payload.status.lower().strip()
    if norm_status in ("completed", "approved_closed"):
        target_status = TaskStatus.COMPLETED
    elif norm_status in ("in_progress", "pending", "transferred_to_manager", "overdue"):
        target_status = effective_task_status(norm_status, task.due_date, task_today())
    else:
        raise HTTPException(400, "Допустимые статусы для изменения: in_progress, completed, overdue")

    old_status = effective_task_status(task.status, task.due_date, task_today()).value
    task.status = target_status

    if task.sheet_task_id:
        await queue_sheet_status(db, current_user.company_id, task.id)

    # Record Audit Log (BE-5.1)
    await record_audit_log(
        db=db,
        company_id=current_user.company_id,
        entity_type="task",
        entity_id=task.id,
        old_status=old_status,
        new_status=target_status.value,
        user_id=current_user.id,
        request=request,
    )

    # If completed, resolve any active alerts linked to this task
    if target_status == TaskStatus.COMPLETED:
        alert_q = select(SystemAlert).where(
            SystemAlert.company_id == current_user.company_id,
            SystemAlert.entity_id == task.id,
            SystemAlert.is_resolved.is_(False),
        )
        alerts = (await db.execute(alert_q)).scalars().all()
        now_dt = datetime.now(timezone.utc)
        for a in alerts:
            a.is_resolved = True
            a.resolved_at = now_dt
            a.resolved_by_user_id = current_user.id
            a.resolution_comment = f"Задача '{task.task_title}' согласована и закрыта пользователем {current_user.full_name}"

    await db.commit()

    return ResponseEnvelope.ok(
        UpdateTaskStatusResponse(
            id=str(task.id),
            status=task.status.value,
            message="Статус задачи успешно обновлен",
        )
    )
