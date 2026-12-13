using LinkUp.Api.Dtos;

namespace LinkUp.Api.Services;

public interface IStopRatingService
{
    /// <summary>The account's ratings of the plan's stops, in stop order. Not found when the plan isn't saved.</summary>
    Task<RatingsResult> ListAsync(Guid userId, Guid planId, CancellationToken cancellationToken);

    /// <summary>
    /// Rates the listed stops of a saved plan; rating a stop again changes the rating. The venue of each stop comes
    /// from the saved plan. Stops that aren't listed are left as they are. Returns all of the plan's ratings.
    /// </summary>
    Task<RatingsResult> RateAsync(
        Guid userId, Guid planId, IReadOnlyList<StopRatingInput> ratings, CancellationToken cancellationToken);

    /// <summary>Removes the rating of a stop. Does nothing when the stop has none.</summary>
    Task ClearAsync(Guid userId, Guid planId, int position, CancellationToken cancellationToken);
}

public abstract record RatingsResult
{
    public sealed record Done(IReadOnlyList<StopRatingDto> Ratings) : RatingsResult;

    /// <summary>The account has not saved this plan.</summary>
    public sealed record PlanNotFound : RatingsResult;

    /// <summary>The ratings are not acceptable; <see cref="Errors"/> says what is wrong, per field.</summary>
    public sealed record Invalid(IReadOnlyDictionary<string, string[]> Errors) : RatingsResult;
}
