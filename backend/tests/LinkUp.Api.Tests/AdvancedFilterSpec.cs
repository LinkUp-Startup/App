using LinkUp.Api.Data.Entities;
using LinkUp.Api.Dtos;

namespace LinkUp.Api.Tests;

/// <summary>
/// The advanced filter rules (#304, docs/advanced-filters.md) written out a second time, independently of
/// AdvancedFilterQueries, so tests check the rules and not just repeat the query.
/// </summary>
internal static class AdvancedFilterSpec
{
    // Where you eat, so a diet filter applies. Listed by hand on purpose.
    private static readonly HashSet<VenueCategory> EatingPlaces =
    [
        VenueCategory.Restaurant, VenueCategory.BarRestaurant, VenueCategory.Cafe,
        VenueCategory.Bakery, VenueCategory.BakeryCafe, VenueCategory.IceCreamShop,
    ];

    public static bool Matches(Venue venue, AdvancedFiltersDto filters)
    {
        if (filters.MaxPriceLevel is { } max && !(venue.PriceLevel is { } level && level <= max)) return false;

        if (filters.Setting == SettingFilter.Indoor
            && venue.Setting is not (VenueSetting.Indoor or VenueSetting.IndoorAndOutdoor)) return false;
        if (filters.Setting == SettingFilter.Outdoor
            && venue.Setting is not (VenueSetting.Outdoor or VenueSetting.IndoorAndOutdoor)) return false;

        var eats = EatingPlaces.Contains(venue.Category);
        if (filters.Vegetarian && eats && venue.VegetarianOptions != true) return false;
        if (filters.Vegan && eats && venue.VeganOptions != true) return false;
        if (filters.GlutenFree && eats && venue.GlutenFreeOptions != true) return false;

        if (filters.WheelchairAccessible && venue.WheelchairAccessible != true) return false;
        return true;
    }

    /// <summary>Each filter on its own.</summary>
    public static TheoryData<string, AdvancedFiltersDto> Singles => new()
    {
        { "price 1", new AdvancedFiltersDto(MaxPriceLevel: 1) },
        { "price 2", new AdvancedFiltersDto(MaxPriceLevel: 2) },
        { "indoor", new AdvancedFiltersDto(Setting: SettingFilter.Indoor) },
        { "outdoor", new AdvancedFiltersDto(Setting: SettingFilter.Outdoor) },
        { "vegetarian", new AdvancedFiltersDto(Vegetarian: true) },
        { "vegan", new AdvancedFiltersDto(Vegan: true) },
        { "gluten-free", new AdvancedFiltersDto(GlutenFree: true) },
        { "wheelchair", new AdvancedFiltersDto(WheelchairAccessible: true) },
    };

    /// <summary>Every single filter, and combinations a user would pick (which may match nothing).</summary>
    public static TheoryData<string, AdvancedFiltersDto> Cases
    {
        get
        {
            var cases = Singles;
            cases.Add("price 3", new AdvancedFiltersDto(MaxPriceLevel: 3));
            cases.Add("every diet", new AdvancedFiltersDto(Vegetarian: true, Vegan: true, GlutenFree: true));
            cases.Add("terrace, cheap, accessible",
                new AdvancedFiltersDto(MaxPriceLevel: 2, Setting: SettingFilter.Outdoor, WheelchairAccessible: true));
            cases.Add("everything", new AdvancedFiltersDto(2, SettingFilter.Indoor, true, true, true, true));
            return cases;
        }
    }
}
