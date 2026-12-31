"""Centralized model registry imported by Alembic and application startup."""

from app.modules.ai.models import (  # noqa: F401
    AIConfiguration,
    AIConversation,
    AIMessage,
    AIPlaybook,
    AIPlaybookRule,
    AIPlaybookRun,
    AIPrompt,
    AITask,
    DocumentChunk,
    DocumentEmbedding,
)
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
from app.modules.collaboration.models import (  # noqa: F401
    ActionItem,
    ContractComment,
    ContractNote,
    ExternalCollaborationLink,
)
from app.modules.contracts.models import (  # noqa: F401
    ClauseDeviation,
    Contract,
    ContractCategory,
    ContractContact,
    ContractFollower,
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
    ContractAppendix,
    CounterpartyDocument,
    Document,
    DocumentAnnotation,
    DocumentComment,
    DocumentVersion,
)
from app.modules.integrations.models import (  # noqa: F401
    InboundWebhookEvent,
    IntegrationCredential,
    IntegrationLog,
    WebhookDelivery,
    WebhookEndpoint,
)
from app.modules.notifications.models import (  # noqa: F401
    Notification,
    NotificationPreference,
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
from app.modules.renewals.models import (  # noqa: F401
    ContractRenewal,
    Obligation,
    ObligationEvidence,
)
from app.modules.reports.models import ReportExport, SavedFilter  # noqa: F401
from app.modules.signatures.models import (  # noqa: F401
    SignatureEvent,
    SignatureParticipant,
    SignatureProvider,
    SignatureRequest,
)
from app.modules.templates.models import (  # noqa: F401
    Clause,
    ClauseVersion,
    Template,
    TemplateVersion,
)
from app.modules.webdav.models import (  # noqa: F401
    WebDavEditToken,
    WebDavLock,
)
from app.modules.workflows.models import (  # noqa: F401
    ApprovalDecision,
    ApprovalRequest,
    Workflow,
    WorkflowEdge,
    WorkflowInstance,
    WorkflowNode,
    WorkflowStepExecution,
    WorkflowVersion,
)
