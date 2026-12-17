using LinkUp.Api.Dtos;

namespace LinkUp.Api.Services;

/// <summary>
/// Who is going to the plan a group chose (#357). Like the votes, the answers of a round only exist for the group's
/// members: for everyone else, and for a round that belongs to another group, the round is "not found".
/// </summary>
public interface IGroupAnswerService
{
    /// <summary>Every member's answer, or null when the round is not found.</summary>
    Task<GroupAnswersDto?> GetAsync(Guid userId, Guid groupId, Guid roundId, CancellationToken cancellationToken);

    /// <summary>Stores whether the user is going, or changes their answer. Only once the group has chosen a plan.</summary>
    Task<AnswerResult> AnswerAsync(Guid userId, Guid groupId, Guid roundId, bool going, CancellationToken cancellationToken);
}

public abstract record AnswerResult
{
    public sealed record Done(GroupAnswersDto Answers) : AnswerResult;

    public sealed record RoundNotFound : AnswerResult;

    /// <summary>The vote is still open, ended in a tie, or nobody voted.</summary>
    public sealed record NoChosenPlan : AnswerResult;
}
