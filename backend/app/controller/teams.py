from fastapi import APIRouter, Depends, File, UploadFile, status
from sqlalchemy.orm import Session

from app.dtos.team import (
    BackupRecommendationResponse,
    InvitationResponse,
    InviteUserRequest,
    JoinByCodeRequest,
    LeadershipTransferResponse,
    MemberRoleUpdateRequest,
    RecoverLeadershipRequest,
    SuccessionUpdateRequest,
    TeamCreateRequest,
    TeamDetailResponse,
    TeamMemberResponse,
    TeamSummaryResponse,
    TeamUpdateRequest,
    TransferOwnershipRequest,
)
from app.models import User, get_db
from app.repo import team_repo
from app.repo.auth_repo import get_current_user

router = APIRouter(tags=["Teams & Invitations"])


@router.post("/api/teams", response_model=TeamDetailResponse, status_code=status.HTTP_201_CREATED)
def create_team(
    payload: TeamCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TeamDetailResponse:
    return team_repo.create_team_record(db, current_user, payload.name, payload.description)


@router.get("/api/teams", response_model=list[TeamSummaryResponse])
def list_my_teams(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[TeamSummaryResponse]:
    return team_repo.list_user_teams(db, current_user)


@router.post("/api/teams/join", response_model=TeamSummaryResponse)
def join_team_by_code(
    payload: JoinByCodeRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TeamSummaryResponse:
    return team_repo.join_by_invite_code(db, current_user, payload.invite_code)


@router.get(
    "/api/teams/backup-recommendations",
    response_model=list[BackupRecommendationResponse],
)
def get_backup_recommendations(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[BackupRecommendationResponse]:
    return team_repo.list_backup_recommendations(db, current_user)


@router.post(
    "/api/teams/{team_id}/backup-recommendation/dismiss",
    status_code=status.HTTP_204_NO_CONTENT,
)
def dismiss_backup_recommendation(
    team_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    team_repo.dismiss_backup_recommendation(db, team_id, current_user)


@router.patch("/api/teams/{team_id}/succession", response_model=TeamDetailResponse)
def update_team_succession(
    team_id: int,
    payload: SuccessionUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TeamDetailResponse:
    return team_repo.update_succession_settings(
        db,
        team_id,
        current_user,
        backup_leader_id=payload.backup_leader_id,
        backup_leader_provided="backup_leader_id" in payload.model_fields_set,
        inactivity_days=payload.inactivity_days,
    )


@router.get(
    "/api/teams/{team_id}/leadership-history",
    response_model=list[LeadershipTransferResponse],
)
def get_leadership_history(
    team_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[LeadershipTransferResponse]:
    return team_repo.list_leadership_history(db, team_id, current_user)


@router.post("/api/teams/{team_id}/recover-leadership", response_model=TeamDetailResponse)
def recover_leadership(
    team_id: int,
    payload: RecoverLeadershipRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TeamDetailResponse:
    return team_repo.recover_team_leadership(db, team_id, current_user, payload.new_owner_id)


@router.get("/api/teams/{team_id}", response_model=TeamDetailResponse)
def get_team_detail(
    team_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TeamDetailResponse:
    return team_repo.fetch_team_detail(db, team_id, current_user)


@router.patch("/api/teams/{team_id}", response_model=TeamSummaryResponse)
def update_team(
    team_id: int,
    payload: TeamUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TeamSummaryResponse:
    return team_repo.update_team_record(
        db,
        team_id,
        current_user,
        payload.name,
        payload.description,
        contributions_public=payload.contributions_public,
        allow_member_self_tasks=payload.allow_member_self_tasks,
        allow_member_blogs=payload.allow_member_blogs,
    )


@router.patch("/api/teams/{team_id}/members/{member_user_id}", response_model=TeamMemberResponse)
def update_member_role(
    team_id: int,
    member_user_id: int,
    payload: MemberRoleUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TeamMemberResponse:
    return team_repo.change_member_role(db, team_id, member_user_id, payload.role, current_user)


@router.delete("/api/teams/{team_id}/members/{member_user_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_member(
    team_id: int,
    member_user_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    team_repo.remove_team_member(db, team_id, member_user_id, current_user)


@router.post("/api/teams/{team_id}/leave", status_code=status.HTTP_204_NO_CONTENT)
def leave_team(
    team_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    team_repo.remove_team_member(db, team_id, current_user.id, current_user)


@router.post("/api/teams/{team_id}/transfer-ownership", response_model=TeamDetailResponse)
def transfer_ownership(
    team_id: int,
    payload: TransferOwnershipRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TeamDetailResponse:
    return team_repo.transfer_team_ownership(db, team_id, payload.new_owner_id, current_user)


@router.post("/api/teams/{team_id}/image", response_model=TeamSummaryResponse)
async def upload_team_image(
    team_id: int,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TeamSummaryResponse:
    return await team_repo.update_team_image(db, team_id, current_user, file)


@router.delete("/api/teams/{team_id}/image", response_model=TeamSummaryResponse)
def remove_team_image(
    team_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TeamSummaryResponse:
    return team_repo.delete_team_image(db, team_id, current_user)


@router.delete("/api/teams/{team_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_team(
    team_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    team_repo.delete_team_record(db, team_id, current_user)


@router.post(
    "/api/teams/{team_id}/invitations",
    response_model=InvitationResponse,
    status_code=status.HTTP_201_CREATED,
)
def send_team_invitation(
    team_id: int,
    payload: InviteUserRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> InvitationResponse:
    return team_repo.create_invitation(db, team_id, payload.identifier, current_user)


@router.get("/api/teams/{team_id}/invitations", response_model=list[InvitationResponse])
def list_team_invitations(
    team_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[InvitationResponse]:
    return team_repo.list_invitations(db, team_id=team_id, actor=current_user)


@router.get("/api/invitations/pending", response_model=list[InvitationResponse])
def list_my_pending_invitations(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[InvitationResponse]:
    return team_repo.list_invitations(db, invitee_id=current_user.id, actor=current_user)


@router.post("/api/invitations/{invitation_id}/accept", response_model=InvitationResponse)
def accept_invitation(
    invitation_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> InvitationResponse:
    return team_repo.respond_to_invitation(db, invitation_id, current_user, accept=True)


@router.post("/api/invitations/{invitation_id}/reject", response_model=InvitationResponse)
def reject_invitation(
    invitation_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> InvitationResponse:
    return team_repo.respond_to_invitation(db, invitation_id, current_user, accept=False)


@router.delete("/api/invitations/{invitation_id}", status_code=status.HTTP_204_NO_CONTENT)
def cancel_invitation(
    invitation_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    team_repo.cancel_team_invitation(db, invitation_id, current_user)
