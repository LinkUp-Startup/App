using LinkUp.Api.Data;
using LinkUp.Api.Data.Entities;
using LinkUp.Api.Dtos;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace LinkUp.Api.Services;

public sealed class StopRatingService(AppDbContext db, TimeProvider clock) : IStopRatingService
{
    public async Task<RatingsResult> ListAsync(Guid userId, Guid planId, CancellationToken cancellationToken)
    {
        if (!await IsSavedAsync(userId, planId, cancellationToken)) return new RatingsResult.PlanNotFound();
        return new RatingsResult.Done(await ReadAsync(userId, planId, cancellationToken));
    }

    public async Task<RatingsResult> RateAsync(
        Guid userId, Guid planId, IReadOnlyList<StopRatingInput> ratings, CancellationToken cancellationToken)
    {
        if (ratings is null || ratings.Count is 0 or > SavedPlanService.MaxItems)
            return Invalid(nameof(RateStopsRequest.Ratings), $"Rate 1 to {SavedPlanService.MaxItems} stops.");

        // The same per-account lock as saving a plan, so rating never races a save that replaces the plan, and a
        // double tap or two devices run one after the other instead of both inserting the same rating.
        await using var transaction = await LockAccountAsync(userId, cancellationToken);

        // The venue of each stop is read from the saved plan, never taken from the request.
        var stops = await db.Plans.AsNoTracking()
            .Where(p => p.UserId == userId && p.SourcePlanId == planId)
            .SelectMany(p => p.Items)
            .ToDictionaryAsync(i => i.Position, i => i.VenueId, cancellationToken);
        if (stops.Count == 0) return new RatingsResult.PlanNotFound();

        var errors = new Dictionary<string, string[]>();
        var seen = new HashSet<int>();
        foreach (var (rating, i) in ratings.Select((rating, i) => (rating, i)))
        {
            if (rating is null)
                errors[$"Ratings[{i}]"] = ["The rating is missing."];
            else if (!stops.ContainsKey(rating.Position))
                errors[$"Ratings[{i}].Position"] = ["The plan has no stop at this position."];
            else if (!seen.Add(rating.Position))
                errors[$"Ratings[{i}].Position"] = ["This stop is rated twice."];
        }
        if (errors.Count > 0) return new RatingsResult.Invalid(errors);

        var positions = ratings.Select(r => r.Position).ToList();
        var existing = await db.StopRatings
            .Where(r => r.UserId == userId && r.SourcePlanId == planId && positions.Contains(r.Position))
            .ToDictionaryAsync(r => r.Position, cancellationToken);

        var now = Now();
        foreach (var rating in ratings)
        {
            var venueId = stops[rating.Position];
            if (existing.TryGetValue(rating.Position, out var current))
            {
                // Sending the same rating again changes nothing, not even the time.
                if (current.Liked == rating.Liked && current.VenueId == venueId) continue;
                current.Liked = rating.Liked;
                current.VenueId = venueId;
                current.UpdatedAt = now;
            }
            else
            {
                db.StopRatings.Add(new StopRating
                {
                    UserId = userId,
                    SourcePlanId = planId,
                    Position = rating.Position,
                    VenueId = venueId,
                    Liked = rating.Liked,
                    CreatedAt = now,
                    UpdatedAt = now,
                });
            }
        }

        await db.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return new RatingsResult.Done(await ReadAsync(userId, planId, cancellationToken));
    }

    public async Task ClearAsync(Guid userId, Guid planId, int position, CancellationToken cancellationToken) =>
        await db.StopRatings
            .Where(r => r.UserId == userId && r.SourcePlanId == planId && r.Position == position)
            .ExecuteDeleteAsync(cancellationToken);

    private Task<bool> IsSavedAsync(Guid userId, Guid planId, CancellationToken cancellationToken) =>
        db.Plans.AnyAsync(p => p.UserId == userId && p.SourcePlanId == planId, cancellationToken);

    private async Task<IReadOnlyList<StopRatingDto>> ReadAsync(Guid userId, Guid planId, CancellationToken cancellationToken) =>
        await db.StopRatings.AsNoTracking()
            .Where(r => r.UserId == userId && r.SourcePlanId == planId)
            .OrderBy(r => r.Position)
            .Select(r => new StopRatingDto(r.Position, r.VenueId, r.Liked, r.UpdatedAt))
            .ToListAsync(cancellationToken);

    private static RatingsResult.Invalid Invalid(string field, string message) =>
        new(new Dictionary<string, string[]> { [field] = [message] });

    // PostgreSQL stores microseconds; truncating here keeps what we return the same as what is stored.
    private DateTimeOffset Now()
    {
        var now = clock.GetUtcNow();
        return new DateTimeOffset(now.Ticks - now.Ticks % 10, TimeSpan.Zero);
    }

    private async Task<IDbContextTransaction> LockAccountAsync(Guid userId, CancellationToken cancellationToken)
    {
        var transaction = await db.Database.BeginTransactionAsync(cancellationToken);
        await db.Database.ExecuteSqlAsync(
            $"SELECT pg_advisory_xact_lock(hashtextextended({userId.ToString()}, 0))", cancellationToken);
        return transaction;
    }
}
