using LinkUp.Api.Dtos;

namespace LinkUp.Api.Services;

/// <summary>
/// The average rating the members gave the plan their group chose (#416). Only the group's owner can see it; like the
/// votes, for anyone outside the group, and for a round of another group, the round is "not found".
/// </summary>
public interface IGroupRatingService
{
    Task<GroupRatingResult> GetAsync(Guid userId, Guid groupId, Guid roundId, CancellationToken cancellationToken);
}

public abstract record GroupRatingResult
{
    public sealed record Done(GroupRatingDto Rating) : GroupRatingResult;

    public sealed record RoundNotFound : GroupRatingResult;

    /// <summary>A member who isn't the group's owner.</summary>
    public sealed record NotTheOwner : GroupRatingResult;

    /// <summary>The vote is still open, ended in a tie, or nobody voted: there is no plan to rate.</summary>
    public sealed record NoChosenPlan : GroupRatingResult;
}
