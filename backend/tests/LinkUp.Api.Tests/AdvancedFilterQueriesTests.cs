using LinkUp.Api.Data;
using LinkUp.Api.Data.Entities;
using LinkUp.Api.Dtos;
using LinkUp.Api.Services;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;

namespace LinkUp.Api.Tests;

// The premium advanced filters (#304) as a database query, on SQLite so the rules are checked as SQL.
public sealed class AdvancedFilterQueriesTests : IAsyncLifetime
{
    private readonly SqliteConnection _connection = new("Data Source=:memory:");
    private AppDbContext _db = null!;

    public async Task InitializeAsync()
    {
        await _connection.OpenAsync();
        _db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseSqlite(_connection).Options);
        await _db.Database.EnsureCreatedAsync();
    }

    public async Task DisposeAsync()
    {
        await _db.DisposeAsync();
        await _connection.DisposeAsync();
    }

    private async Task<int[]> MatchingAsync(AdvancedFiltersDto? filters, params Venue[] venues)
    {
        _db.Venues.AddRange(venues);
        await _db.SaveChangesAsync();
        return await _db.Venues.MatchingFilters(filters).OrderBy(v => v.Id).Select(v => v.Id).ToArrayAsync();
    }

    private static Venue Venue(int id, VenueCategory category = VenueCategory.Restaurant) => new()
    {
        Id = id,
        Name = $"Venue {id}",
        Category = category,
        Address = $"Address {id}",
    };

    [Fact]
    public async Task No_filters_or_all_off_keep_every_venue()
    {
        Assert.Equal(new[] { 1, 2 }, await MatchingAsync(null, Venue(1), Venue(2)));
        Assert.Equal(new[] { 1, 2 }, await _db.Venues.MatchingFilters(new AdvancedFiltersDto()).OrderBy(v => v.Id)
            .Select(v => v.Id).ToArrayAsync());
    }

    [Fact]
    public async Task Max_price_level_leaves_out_dearer_and_unpriced_venues()
    {
        var cheap = Venue(1); cheap.PriceLevel = 1;
        var mid = Venue(2); mid.PriceLevel = 2;
        var dear = Venue(3); dear.PriceLevel = 4;
        var unknown = Venue(4);

        Assert.Equal(new[] { 1, 2 }, await MatchingAsync(new AdvancedFiltersDto(MaxPriceLevel: 2), cheap, mid, dear, unknown));
    }

    [Theory]
    [InlineData(SettingFilter.Indoor, new[] { 1, 3 })]
    [InlineData(SettingFilter.Outdoor, new[] { 2, 3 })]
    public async Task Setting_keeps_venues_with_that_side_including_both(SettingFilter setting, int[] expected)
    {
        var inside = Venue(1); inside.Setting = VenueSetting.Indoor;
        var outside = Venue(2); outside.Setting = VenueSetting.Outdoor;
        var terrace = Venue(3); terrace.Setting = VenueSetting.IndoorAndOutdoor;
        var unknown = Venue(4);

        Assert.Equal(expected, await MatchingAsync(new AdvancedFiltersDto(Setting: setting), inside, outside, terrace, unknown));
    }

    [Fact]
    public async Task Diet_filters_need_a_known_yes_from_places_where_you_eat()
    {
        var vegetarian = Venue(1); vegetarian.VegetarianOptions = true;
        var meatOnly = Venue(2); meatOnly.VegetarianOptions = false;
        var unknown = Venue(3, VenueCategory.Cafe);
        var bar = Venue(4, VenueCategory.Bar); // drinks first: not excluded for its menu
        var club = Venue(5, VenueCategory.Nightclub);
        var museum = Venue(6, VenueCategory.Museum); museum.VegetarianOptions = false;

        Assert.Equal(new[] { 1, 4, 5, 6 },
            await MatchingAsync(new AdvancedFiltersDto(Vegetarian: true), vegetarian, meatOnly, unknown, bar, club, museum));
    }

    [Fact]
    public async Task Every_diet_asked_for_must_be_offered()
    {
        var all = Venue(1); all.VegetarianOptions = true; all.VeganOptions = true; all.GlutenFreeOptions = true;
        var noVegan = Venue(2); noVegan.VegetarianOptions = true; noVegan.GlutenFreeOptions = true;
        var noGlutenFree = Venue(3); noGlutenFree.VegetarianOptions = true; noGlutenFree.VeganOptions = true;

        Assert.Equal(new[] { 1 }, await MatchingAsync(
            new AdvancedFiltersDto(Vegetarian: true, Vegan: true, GlutenFree: true), all, noVegan, noGlutenFree));
    }

    [Fact]
    public async Task Wheelchair_access_applies_to_every_kind_of_venue()
    {
        var accessible = Venue(1, VenueCategory.Museum); accessible.WheelchairAccessible = true;
        var steps = Venue(2, VenueCategory.Nightclub); steps.WheelchairAccessible = false;
        var unknown = Venue(3, VenueCategory.Bar);

        Assert.Equal(new[] { 1 }, await MatchingAsync(new AdvancedFiltersDto(WheelchairAccessible: true), accessible, steps, unknown));
    }

    [Fact]
    public async Task Filters_combine()
    {
        var match = Venue(1); match.PriceLevel = 2; match.Setting = VenueSetting.IndoorAndOutdoor;
        match.WheelchairAccessible = true;
        var tooDear = Venue(2); tooDear.PriceLevel = 3; tooDear.Setting = VenueSetting.Outdoor;
        tooDear.WheelchairAccessible = true;
        var indoorOnly = Venue(3); indoorOnly.PriceLevel = 1; indoorOnly.Setting = VenueSetting.Indoor;
        indoorOnly.WheelchairAccessible = true;

        Assert.Equal(new[] { 1 }, await MatchingAsync(
            new AdvancedFiltersDto(MaxPriceLevel: 2, Setting: SettingFilter.Outdoor, WheelchairAccessible: true),
            match, tooDear, indoorOnly));
    }
}
