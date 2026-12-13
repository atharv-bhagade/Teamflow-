from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from app.dtos.auth import UserBrief
from app.models import InvitationStatus, TeamRole, TransferType


class TeamCreateRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    description: str = Field(default="", max_length=1000)


class TeamUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    description: str | None = Field(default=None, max_length=1000)
    contributions_public: bool | None = None
    allow_member_self_tasks: bool | None = None
    allow_member_blogs: bool | None = None


class JoinByCodeRequest(BaseModel):
    invite_code: str = Field(..., min_length=4, max_length=24)


class MemberRoleUpdateRequest(BaseModel):
    role: TeamRole


class TransferOwnershipRequest(BaseModel):
    new_owner_id: int


class SuccessionUpdateRequest(BaseModel):
    backup_leader_id: int | None = None
    inactivity_days: int | None = Field(default=None, ge=1, le=365)


class RecoverLeadershipRequest(BaseModel):
    new_owner_id: int | None = None


class TeamMemberResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    role: TeamRole
    joined_at: datetime
    user: UserBrief


class TeamSummaryResponse(BaseModel):
    id: int
    name: str
    description: str
    image_url: str | None = None
    invite_code: str
    owner_id: int
    owner: UserBrief
    my_role: TeamRole
    member_count: int
    backup_leader_id: int | None = None
    backup_leader: UserBrief | None = None
    inactivity_days: int = 15
    leader_last_active_at: datetime
    needs_leadership_recovery: bool = False
    can_recover_leadership: bool = False
    contributions_public: bool = False
    allow_member_blogs: bool = True
    allow_member_self_tasks: bool = True
    created_at: datetime


class TeamDetailResponse(TeamSummaryResponse):
    members: list[TeamMemberResponse] = []


class LeadershipTransferResponse(BaseModel):
    id: int
    team_id: int
    from_user: UserBrief | None = None
    to_user: UserBrief | None = None
    transfer_type: TransferType
    reason: str
    transferred_at: datetime


class BackupRecommendationResponse(BaseModel):
    team_id: int
    team_name: str
    recommended_member: UserBrief
    eligible_members: list[UserBrief]


class InviteUserRequest(BaseModel):
    identifier: str = Field(..., min_length=2, max_length=255)


class InvitationResponse(BaseModel):
    id: int
    team_id: int
    team_name: str
    team_description: str
    invited_by: UserBrief
    invitee: UserBrief
    status: InvitationStatus
    created_at: datetime
    responded_at: datetime | None = None
