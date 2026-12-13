using LinkUp.Api.Data;
using LinkUp.Api.Planning;
using Microsoft.EntityFrameworkCore;

namespace LinkUp.Api.Services;

public interface ITasteService
{
    /// <summary>What the account's ratings say about its taste; empty when it has not rated anything.</summary>
    Task<TasteProfile> GetAsync(Guid userId, CancellationToken cancellationToken);
}

public sealed class TasteService(AppDbContext db, ILogger<TasteService> logger) : ITasteService
{
    public async Task<TasteProfile> GetAsync(Guid userId, CancellationToken cancellationToken)
    {
        try
        {
            var rated = await db.StopRatings
                .AsNoTracking()
                .Where(r => r.UserId == userId)
                .Join(db.Venues, r => r.VenueId, v => v.Id, (r, v) => new RatedVenue(v.Id, v.Category, r.Liked, r.UpdatedAt))
                .ToListAsync(cancellationToken);
            return TasteProfile.From(rated);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            // The ratings only improve the plans: not being able to read them must not stop a night being planned.
            logger.LogWarning(ex, "Could not read the ratings of an account; planning without taste");
            return TasteProfile.Empty;
        }
    }
}
