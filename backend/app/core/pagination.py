import math
from typing import Any

from pydantic import BaseModel


class PaginationMeta(BaseModel):
    page: int
    page_size: int
    total_items: int
    total_pages: int
    has_next: bool


class PaginatedResponse[T](BaseModel):
    items: list[T]
    pagination: PaginationMeta


def build_pagination(page: int, page_size: int, total_items: int) -> PaginationMeta:
    total_pages = max(1, math.ceil(total_items / page_size)) if total_items > 0 else 1
    return PaginationMeta(
        page=page,
        page_size=page_size,
        total_items=total_items,
        total_pages=total_pages,
        has_next=page < total_pages,
    )


def paginate_dict(items: list[Any], page: int, page_size: int, total_items: int) -> dict[str, Any]:
    return {
        "items": items,
        "pagination": build_pagination(page, page_size, total_items),
    }
