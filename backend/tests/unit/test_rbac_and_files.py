import pytest

from app.core.rbac import can
from app.features.ingestion.reader import FileRejected, check_file
from app.shared.enums import Role


@pytest.mark.parametrize("role,permission,expected", [
    (Role.MP_OFFICE, "project.assign_agency", False),
    (Role.MP_OFFICE, "project.create_recommendation", True),
    (Role.DISTRICT_AUTHORITY, "project.assign_agency", True),
    (Role.DISTRICT_AUDITOR, "project.assign_agency", False),
    (Role.PLATFORM_ADMIN, "project.assign_agency", False),
    (Role.PLATFORM_ADMIN, "users.manage", True),
    (Role.DISTRICT_AUDITOR, "users.manage", False),
    (Role.IMPLEMENTING_AGENCY, "ingestion.upload", False),
    (Role.MP_OFFICE, "project.view_payments", False),
    (None, "project.view", False),
])
def test_permission_matrix(role, permission, expected):
    assert can(role, permission) is expected


@pytest.mark.parametrize("name,data,code", [
    ("a.xlsm", b"PK\x03\x04", "UNSUPPORTED_FILE_TYPE"),
    ("a.xlsx", b"not a zip", "UNSUPPORTED_FILE_TYPE"),
    ("a.csv", b"", "VALIDATION_ERROR"),
    ("a.csv", b"x" * 20, "FILE_TOO_LARGE"),
    ("a.pdf", b"%PDF", "UNSUPPORTED_FILE_TYPE"),
])
def test_file_checks(name, data, code):
    with pytest.raises(FileRejected) as e:
        check_file(name, data, 10)
    assert e.value.code == code


def test_valid_files_pass():
    assert check_file("a.xlsx", b"PK\x03\x04rest", 100) == "xlsx"
    assert check_file("A.CSV", b"project_id\n1", 100) == "csv"
