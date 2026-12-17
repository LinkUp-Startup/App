namespace LinkUp.Api.Dtos;

/// <summary>How the group liked the plan it chose in a round, from the members' ratings of its stops (#416).</summary>
public sealed record GroupRatingDto(
    Guid RoundId,
    // The plan the ratings are about: the only winner of the closed vote
    Guid PlanId,
    // From 0 to 1: for each member who rated, the share of the stops they rated that they liked, averaged over those
    // members, so everyone counts the same however many stops they rated. Rounded to 2 decimals. Null until someone
    // has rated.
    double? AverageLiked,
    // How many members rated at least one stop
    int RatedCount,
    // How many members the group has now; only their ratings count
    int MemberCount);
