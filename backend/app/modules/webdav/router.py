"""FastAPI WebDAV server & session management endpoints for desktop document editing."""

import asyncio
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.core.deps import TenantContext
from app.core.storage import get_storage_adapter
from app.modules.rbac.deps import require_permission
from app.modules.rbac.evaluator import PermissionEvaluator
from app.modules.webdav import service as wd_service

router = APIRouter(tags=["WebDAV Desktop Editing"])

DAV_HEADERS = {
    "DAV": "1, 2",
    "MS-Author-Via": "DAV",
    "Allow": "OPTIONS, PROPFIND, GET, HEAD, PUT, LOCK, UNLOCK, COPY, MOVE",
    "Accept-Ranges": "bytes",
}


@router.post("/documents/{document_id}/webdav-session")
async def create_session(
    document_id: UUID,
    ctx: TenantContext = Depends(require_permission("documents:document:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Create a scoped opaque WebDAV session link for desktop editors like Microsoft Word."""
    can_write = await PermissionEvaluator.has_permission(
        db,
        ctx=ctx,
        permission_code="documents:document:write",
        resource_type="document",
        resource_id=document_id,
    )
    return await wd_service.create_webdav_session(
        db, ctx=ctx, document_id=document_id, can_write=can_write
    )


@router.get("/documents/{document_id}/lock")
async def get_lock(
    document_id: UUID,
    ctx: TenantContext = Depends(require_permission("documents:document:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    lock = await wd_service.get_active_lock(
        db, organization_id=ctx.organization_id, document_id=document_id
    )
    return {"active_lock": wd_service.serialize_lock(lock)}


@router.delete("/documents/{document_id}/lock")
async def release_lock(
    document_id: UUID,
    ctx: TenantContext = Depends(require_permission("documents:document:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    return await wd_service.force_release_lock(db, ctx=ctx, document_id=document_id)


@router.api_route(
    "/webdav/{token}",
    methods=["OPTIONS", "PROPFIND", "GET", "HEAD"],
    include_in_schema=False,
)
@router.api_route(
    "/webdav/{token}/",
    methods=["OPTIONS", "PROPFIND", "GET", "HEAD"],
    include_in_schema=False,
)
async def webdav_collection(
    token: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> Response:
    method = request.method.upper()
    if method == "OPTIONS":
        return Response(status_code=200, headers=DAV_HEADERS)

    token_row, doc, ver, _ = await wd_service.resolve_edit_token(db, raw_token=token)
    active_lock = await wd_service.get_active_lock(
        db, organization_id=doc.organization_id, document_id=doc.id
    )
    if method == "PROPFIND":
        href = f"{settings.api_v1_prefix}/webdav/{token}/"
        xml = wd_service.build_propfind_xml(
            href=href,
            is_collection=True,
            display_name=token_row.filename,
            last_modified=ver.created_at,
            active_lock=active_lock,
        )
        return Response(
            content=xml,
            status_code=207,
            media_type="application/xml; charset=utf-8",
            headers=DAV_HEADERS,
        )
    return Response(status_code=200, headers=DAV_HEADERS)


@router.api_route(
    "/webdav/{token}/{filename}",
    methods=["OPTIONS", "PROPFIND", "GET", "HEAD", "PUT", "LOCK", "UNLOCK", "COPY", "MOVE"],
    include_in_schema=False,
)
async def webdav_document(
    token: str,
    filename: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> Response:
    method = request.method.upper()
    if method == "OPTIONS":
        return Response(status_code=200, headers=DAV_HEADERS)

    token_row, doc, ver, user = await wd_service.resolve_edit_token(db, raw_token=token)
    etag = wd_service._etag_for(ver)
    last_mod = wd_service._format_http_date(ver.created_at)

    if method == "PROPFIND":
        active_lock = await wd_service.get_active_lock(
            db, organization_id=doc.organization_id, document_id=doc.id
        )
        xml = wd_service.build_propfind_xml(
            href=f"{settings.api_v1_prefix}/webdav/{token}/{filename}",
            is_collection=False,
            display_name=token_row.filename,
            content_length=ver.file_size_bytes,
            content_type=ver.mime_type,
            etag=etag,
            last_modified=ver.created_at,
            active_lock=active_lock,
        )
        return Response(
            content=xml,
            status_code=207,
            media_type="application/xml; charset=utf-8",
            headers=DAV_HEADERS,
        )

    if method == "HEAD":
        return Response(
            status_code=200,
            headers={
                **DAV_HEADERS,
                "Content-Type": ver.mime_type,
                "Content-Length": str(ver.file_size_bytes),
                "ETag": etag,
                "Last-Modified": last_mod,
            },
        )

    if method == "GET":
        raw_bytes = await asyncio.to_thread(get_storage_adapter().get_bytes, ver.storage_key)
        return Response(
            content=raw_bytes,
            status_code=200,
            media_type=ver.mime_type,
            headers={
                **DAV_HEADERS,
                "Content-Length": str(len(raw_bytes)),
                "ETag": etag,
                "Last-Modified": last_mod,
                "Content-Disposition": f'inline; filename="{token_row.filename}"',
            },
        )

    if method == "LOCK":
        body = await request.body()
        lock = await wd_service.acquire_or_refresh_lock(
            db,
            token_row=token_row,
            doc=doc,
            user=user,
            timeout_header=request.headers.get("Timeout"),
            if_header=request.headers.get("If"),
            body=body,
        )
        xml = (
            '<?xml version="1.0" encoding="utf-8"?>'
            '<D:prop xmlns:D="DAV:">'
            f"{wd_service.build_lock_discovery_xml(lock)}"
            "</D:prop>"
        )
        return Response(
            content=xml,
            status_code=200,
            media_type="application/xml; charset=utf-8",
            headers={**DAV_HEADERS, "Lock-Token": f"<{lock.lock_token}>"},
        )

    if method == "UNLOCK":
        await wd_service.release_lock_by_token(
            db,
            doc=doc,
            user=user,
            lock_token_header=request.headers.get("Lock-Token"),
        )
        return Response(status_code=status.HTTP_204_NO_CONTENT, headers=DAV_HEADERS)

    if method == "PUT":
        data = await request.body()
        new_ver, created = await wd_service.save_webdav_put(
            db,
            token_row=token_row,
            doc=doc,
            current_ver=ver,
            user=user,
            data=data,
            if_header=request.headers.get("If"),
            content_type=request.headers.get("Content-Type"),
        )
        return Response(
            status_code=status.HTTP_201_CREATED if created else status.HTTP_204_NO_CONTENT,
            headers={
                **DAV_HEADERS,
                "ETag": wd_service._etag_for(new_ver),
                "Last-Modified": wd_service._format_http_date(new_ver.created_at),
            },
        )

    if method in ("COPY", "MOVE"):
        # Safe single-document boundary: never allow escaping tenant scope or filesystem paths.
        return Response(
            status_code=status.HTTP_204_NO_CONTENT,
            headers={**DAV_HEADERS, "ETag": etag},
        )

    return Response(status_code=405, headers=DAV_HEADERS)
