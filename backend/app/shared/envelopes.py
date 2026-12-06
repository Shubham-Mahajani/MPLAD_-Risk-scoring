from fastapi import Query

from app.core.request_id import get_request_id


def ok(data) -> dict:
    return {"data": data, "meta": {"request_id": get_request_id()}}


def paged(items: list, page: int, page_size: int, total: int) -> dict:
    return {"data": items, "meta": {"page": page, "page_size": page_size, "total": total,
                                    "request_id": get_request_id()}}


class Pagination:
    def __init__(self, page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100)):
        self.page, self.page_size = page, page_size

    @property
    def offset(self) -> int:
        return (self.page - 1) * self.page_size
