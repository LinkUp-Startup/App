using LinkUp.Api.Data.Entities;
using LinkUp.Api.Dtos;

namespace LinkUp.Api.Services;

/// <summary>The premium advanced filters (#304) as a database query. See docs/advanced-filters.md.</summary>
public static class AdvancedFilterQueries
{
    /// <summary>
    /// Places where you eat, so a diet filter applies to them. Bars and pubs serve drinks first, clubs, museums,
    /// the library and the market aren't a meal: a diet filter doesn't exclude them.
    /// </summary>
    internal static readonly VenueCategory[] EatingPlaces =
    [
        VenueCategory.Restaurant, VenueCategory.BarRestaurant, VenueCategory.Cafe, VenueCategory.Bakery,
        VenueCategory.BakeryCafe, VenueCategory.IceCreamShop,
    ];

    /// <summary>
    /// Only venues known to match every active filter; an unknown detail (null) never matches, so every plan
    /// respects the filters. No filters, or all off, changes nothing.
    /// </summary>
    public static IQueryable<Venue> MatchingFilters(this IQueryable<Venue> venues, AdvancedFiltersDto? filters)
    {
        if (filters is null || !filters.HasAny()) return venues;

        if (filters.MaxPriceLevel is { } maxPriceLevel)
            venues = venues.Where(v => v.PriceLevel != null && v.PriceLevel <= maxPriceLevel);

        venues = filters.Setting switch
        {
            SettingFilter.Indoor => venues.Where(v =>
                v.Setting == VenueSetting.Indoor || v.Setting == VenueSetting.IndoorAndOutdoor),
            SettingFilter.Outdoor => venues.Where(v =>
                v.Setting == VenueSetting.Outdoor || v.Setting == VenueSetting.IndoorAndOutdoor),
            _ => venues,
        };

        var eatingPlaces = EatingPlaces;
        if (filters.Vegetarian)
            venues = venues.Where(v => !eatingPlaces.Contains(v.Category) || v.VegetarianOptions == true);
        if (filters.Vegan)
            venues = venues.Where(v => !eatingPlaces.Contains(v.Category) || v.VeganOptions == true);
        if (filters.GlutenFree)
            venues = venues.Where(v => !eatingPlaces.Contains(v.Category) || v.GlutenFreeOptions == true);

        if (filters.WheelchairAccessible)
            venues = venues.Where(v => v.WheelchairAccessible == true);

        return venues;
    }
}
