using LinkUp.Api.Data.Entities;
using LinkUp.Api.Dtos;
using LinkUp.Api.Services;

namespace LinkUp.Api.Planning;

/// <summary>Narrows the filtered candidates to the ones sent to the AI.</summary>
public static class CandidateSelector
{
    /// <summary>How many times more likely a venue the person liked is to be picked than one they didn't rate.</summary>
    public const double LikedWeight = 3;
    private const double PromotedWeight = 1.5;

    internal static double Weight(Venue venue, TasteProfile? taste)
    {
        // A like takes precedence. Promotion never stacks with it.
        if (taste?.LikedVenueIds.Contains(venue.Id) == true) return LikedWeight;
        if (!venue.IsPromoted || taste?.DislikedVenueIds.Contains(venue.Id) == true ||
            taste?.DislikedCategories.Contains(venue.Category) == true) return 1;
        return PromotedWeight;
    }

    /// <summary>
    /// Takes turns between the selected activities, picking a random venue for each, until <paramref name="max"/>
    /// venues are chosen. Every activity gets its share, a venue serving two activities counts once, and
    /// repeating a request gives different venues. Fewer than <paramref name="max"/> candidates are returned unchanged.
    /// Venues in <paramref name="taste"/>'s liked list come up <see cref="LikedWeight"/> times as often.
    /// </summary>
    public static IReadOnlyList<Venue> Select(
        IReadOnlyList<Venue> candidates, IReadOnlyList<Activity> activities, int max, Random random,
        TasteProfile? taste = null)
    {
        if (candidates.Count <= max) return candidates;

        // A weighted shuffle: the smaller the key the earlier the venue, and a heavier venue gets smaller keys.
        double ShuffleKey(Venue venue) => -Math.Log(1 - random.NextDouble()) / Weight(venue, taste);

        var pools = activities
            .Select(activity => new Queue<Venue>(candidates
                .Where(v => VenueFilteringService.CategoriesFor(activity).Contains(v.Category))
                .OrderBy(ShuffleKey)))
            .Where(pool => pool.Count > 0)
            .ToList();

        var chosen = new HashSet<Venue>();
        while (chosen.Count < max && pools.Any(pool => pool.Count > 0))
        {
            foreach (var pool in pools)
            {
                while (pool.TryDequeue(out var venue) && !chosen.Add(venue))
                {
                    // Already chosen for another activity: take the next one.
                }

                if (chosen.Count == max) break;
            }
        }

        // Same order as the filtered list, so the prompt doesn't group venues by activity.
        return candidates.Where(chosen.Contains).ToList();
    }
}
