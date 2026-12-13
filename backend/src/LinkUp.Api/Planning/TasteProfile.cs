using LinkUp.Api.Data.Entities;

namespace LinkUp.Api.Planning;

/// <summary>A venue a person rated the day after a night out (#338), with the category it is in.</summary>
public sealed record RatedVenue(int VenueId, VenueCategory Category, bool Liked, DateTimeOffset RatedAt);

/// <summary>
/// What one person's ratings say about their taste (#340): venues they liked or disliked, and the kinds of place
/// they like or don't. Built in code from the ratings, so what reaches the planner is fixed and checkable.
/// </summary>
public sealed class TasteProfile
{
    /// <summary>A category only counts as disliked from this many rated venues, so one bad evening is not a pattern.</summary>
    public const int MinRatingsToDislikeCategory = 2;

    public static TasteProfile Empty { get; } = new(new HashSet<int>(), new HashSet<int>(), [], []);

    private TasteProfile(
        IReadOnlySet<int> likedVenueIds, IReadOnlySet<int> dislikedVenueIds,
        IReadOnlyList<VenueCategory> likedCategories, IReadOnlyList<VenueCategory> dislikedCategories)
    {
        LikedVenueIds = likedVenueIds;
        DislikedVenueIds = dislikedVenueIds;
        LikedCategories = likedCategories;
        DislikedCategories = dislikedCategories;
    }

    public IReadOnlySet<int> LikedVenueIds { get; }

    public IReadOnlySet<int> DislikedVenueIds { get; }

    /// <summary>Categories with more likes than dislikes.</summary>
    public IReadOnlyList<VenueCategory> LikedCategories { get; }

    /// <summary>Categories with more dislikes than likes, from <see cref="MinRatingsToDislikeCategory"/> rated venues.</summary>
    public IReadOnlyList<VenueCategory> DislikedCategories { get; }

    public bool IsEmpty =>
        LikedVenueIds.Count == 0 && DislikedVenueIds.Count == 0 && LikedCategories.Count == 0 && DislikedCategories.Count == 0;

    /// <summary>
    /// Builds the profile. A venue rated on several nights counts once, with its latest rating, so going to the same
    /// place again and changing one's mind replaces the old opinion instead of adding to it.
    /// </summary>
    public static TasteProfile From(IEnumerable<RatedVenue> ratings)
    {
        var latest = ratings
            .GroupBy(r => r.VenueId)
            .Select(g => g.OrderByDescending(r => r.RatedAt).First())
            .ToList();
        if (latest.Count == 0) return Empty;

        var liked = latest.Where(r => r.Liked).Select(r => r.VenueId).ToHashSet();
        var disliked = latest.Where(r => !r.Liked).Select(r => r.VenueId).ToHashSet();

        var byCategory = latest
            .GroupBy(r => r.Category)
            .Select(g => (Category: g.Key, Likes: g.Count(r => r.Liked), Dislikes: g.Count(r => !r.Liked)))
            .OrderBy(c => c.Category)
            .ToList();
        var likedCategories = byCategory.Where(c => c.Likes > c.Dislikes).Select(c => c.Category).ToList();
        var dislikedCategories = byCategory
            .Where(c => c.Dislikes > c.Likes && c.Likes + c.Dislikes >= MinRatingsToDislikeCategory)
            .Select(c => c.Category)
            .ToList();
        return new TasteProfile(liked, disliked, likedCategories, dislikedCategories);
    }

    /// <summary>
    /// The candidates without the venues the person disliked, but never fewer than <paramref name="minimum"/>: when
    /// leaving them out would leave too few to plan with, enough disliked venues stay (the first ones in the list).
    /// </summary>
    public IReadOnlyList<Venue> WithoutDisliked(IReadOnlyList<Venue> candidates, int minimum)
    {
        if (DislikedVenueIds.Count == 0 || !candidates.Any(v => DislikedVenueIds.Contains(v.Id))) return candidates;

        var kept = candidates.Count(v => !DislikedVenueIds.Contains(v.Id));
        var putBack = candidates
            .Where(v => DislikedVenueIds.Contains(v.Id))
            .Take(Math.Max(0, minimum - kept))
            .ToHashSet();
        return candidates.Where(v => !DislikedVenueIds.Contains(v.Id) || putBack.Contains(v)).ToList();
    }
}
