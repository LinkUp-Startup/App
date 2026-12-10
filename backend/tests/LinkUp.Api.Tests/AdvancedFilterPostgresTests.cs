using LinkUp.Api.Data.Entities;
using LinkUp.Api.Dtos;
using LinkUp.Api.Services;
using Microsoft.EntityFrameworkCore;

namespace LinkUp.Api.Tests;

// The advanced filters (#304) on PostgreSQL against the real Lleida dataset: Setting is stored as text there and the
// details are nullable, so this checks the translation the SQLite tests can't.
public sealed class AdvancedFilterPostgresTests(AuthApiFactory factory) : IClassFixture<AuthApiFactory>
{
    public static TheoryData<string, AdvancedFiltersDto> Cases => AdvancedFilterSpec.Cases;
    public static TheoryData<string, AdvancedFiltersDto> Singles => AdvancedFilterSpec.Singles;

    private Task<List<Venue>> AllVenuesAsync() =>
        factory.WithDbAsync(db => db.Venues.AsNoTracking().OrderBy(v => v.Id).ToListAsync());

    private Task<int[]> MatchingIdsAsync(AdvancedFiltersDto filters) =>
        factory.WithDbAsync(db => db.Venues.MatchingFilters(filters).OrderBy(v => v.Id).Select(v => v.Id).ToArrayAsync());

    [Theory]
    [MemberData(nameof(Cases))]
    public async Task Keeps_exactly_the_venues_known_to_match(string name, AdvancedFiltersDto filters)
    {
        var venues = await AllVenuesAsync();

        var expected = venues.Where(v => AdvancedFilterSpec.Matches(v, filters)).Select(v => v.Id).ToList();
        var actual = (await MatchingIdsAsync(filters)).ToList();

        Assert.True(expected.SequenceEqual(actual), $"Filter \"{name}\" kept the wrong venues.");
    }

    // Guards against a filter that silently does nothing, or removes everything.
    [Theory]
    [MemberData(nameof(Singles))]
    public async Task Each_filter_narrows_the_dataset_without_emptying_it(string name, AdvancedFiltersDto filters)
    {
        var total = (await AllVenuesAsync()).Count;
        var kept = (await MatchingIdsAsync(filters)).Length;

        Assert.True(kept > 0 && kept < total, $"Filter \"{name}\" kept {kept} of {total} venues.");
    }

    [Fact]
    public async Task Known_venues_land_on_the_right_side()
    {
        int Id(List<Venue> venues, string venueName) => venues.Single(v => v.Name == venueName).Id;
        var venues = await AllVenuesAsync();

        // Teresa Carles has every diet and a terrace; Blackberry is known not to be wheelchair accessible.
        Assert.Contains(Id(venues, "Teresa Carles"),
            await MatchingIdsAsync(new AdvancedFiltersDto(Setting: SettingFilter.Outdoor, Vegetarian: true, Vegan: true, GlutenFree: true)));
        Assert.DoesNotContain(Id(venues, "Blackberry"),
            await MatchingIdsAsync(new AdvancedFiltersDto(WheelchairAccessible: true)));
        // A club serves no menu, so a diet filter doesn't remove it; a closed-off detail (no outdoor seating) does.
        var traganits = Id(venues, "Traganits");
        Assert.Contains(traganits, await MatchingIdsAsync(new AdvancedFiltersDto(Vegan: true)));
        Assert.DoesNotContain(traganits, await MatchingIdsAsync(new AdvancedFiltersDto(Setting: SettingFilter.Outdoor)));
    }
}
