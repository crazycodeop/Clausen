"""Centralized model registry imported by Alembic and application startup."""

from app.modules.audit.models import AuditLog  # noqa: F401
from app.modules.auth.models import (  # noqa: F401
    EmailVerificationToken,
    LoginAttempt,
    OAuthAccount,
    PasswordResetToken,
    RefreshToken,
    User,
    UserMfaMethod,
    UserMfaRecoveryCode,
    UserSession,
)
from app.modules.contracts.models import (  # noqa: F401
    Contract,
    ContractCategory,
    ContractContact,
    ContractParty,
    ContractRelationship,
    ContractStatus,
    ContractStatusHistory,
    ContractStatusTransition,
    ContractTag,
    ContractTagAssignment,
)
from app.modules.counterparties.models import (  # noqa: F401
    Counterparty,
    CounterpartyContact,
)
from app.modules.documents.models import (  # noqa: F401
    CounterpartyDocument,
    Document,
    DocumentAnnotation,
    DocumentComment,
    DocumentVersion,
)
from app.modules.organizations.models import (  # noqa: F401
    Department,
    DepartmentMembership,
    Organization,
    OrganizationInvitation,
    OrganizationMembership,
)
from app.modules.outbox.models import BackgroundJob, EmailLog, OutboxEvent  # noqa: F401
from app.modules.rbac.models import (  # noqa: F401
    Permission,
    ResourcePermission,
    Role,
    RolePermission,
    UserRoleAssignment,
)
from app.modules.templates.models import (  # noqa: F401
    Clause,
    ClauseVersion,
    Template,
    TemplateVersion,
)
