using LinkUp.Api.Data.Entities;
using LinkUp.Api.Data.Seed;

namespace LinkUp.Api.Tests;

public sealed class VenueSeedDataTests
{
    private static readonly IReadOnlyList<Venue> Venues = VenueSeedData.Load();

    [Fact]
    public void Dataset_loads_with_unique_ids()
    {
        Assert.NotEmpty(Venues);
        Assert.Equal(Venues.Count, Venues.Select(v => v.Id).Distinct().Count());
    }

    [Fact]
    public void Every_venue_has_opening_hours() =>
        Assert.All(Venues, v => Assert.NotEmpty(v.OpeningHours));

    [Fact]
    public void Every_known_spend_range_is_valid_and_has_a_price_level() =>
        Assert.All(Venues.Where(v => v.MinSpend is not null || v.MaxSpend is not null), v =>
        {
            Assert.NotNull(v.PriceLevel);
            Assert.InRange(v.PriceLevel.Value, 1, 4);
            Assert.True(v.MinSpend <= v.MaxSpend);
        });

    [Fact]
    public void An_unknown_spend_stays_unknown()
    {
        var venue = Venues.Single(v => v.Name == "Maracas"); // no source states a typical spend

        Assert.Null(venue.MinSpend);
        Assert.Null(venue.MaxSpend);
        Assert.Null(venue.PriceLevel);
        Assert.Null(venue.EstimatedSpendPerPerson);
    }

    [Fact]
    public void Teresa_carles_has_every_new_detail()
    {
        var venue = Venues.Single(v => v.Name == "Teresa Carles"); // a vegetarian restaurant with a terrace

        Assert.Equal(VenueSetting.IndoorAndOutdoor, venue.Setting);
        Assert.True(venue.VegetarianOptions);
        Assert.True(venue.VeganOptions);
        Assert.True(venue.GlutenFreeOptions);
        Assert.True(venue.WheelchairAccessible);
    }

    [Fact]
    public void A_detail_no_source_states_stays_unknown()
    {
        var venue = Venues.Single(v => v.Name == "Kimo"); // its listings mention no vegan dishes

        Assert.Equal(VenueSetting.Indoor, venue.Setting);
        Assert.True(venue.VegetarianOptions);
        Assert.Null(venue.VeganOptions);
    }

    [Fact]
    public void Closed_venues_are_kept_but_hidden()
    {
        Assert.False(Venues.Single(v => v.Name == "Una Bola de Farggi").IsActive);
        Assert.False(Venues.Single(v => v.Name == "G-Bar Lleida").IsActive);
        Assert.True(Venues.Single(v => v.Name == "Kimo").IsActive);
    }

    [Fact]
    public void Every_venue_with_details_says_where_they_come_from()
    {
        using var stream = typeof(VenueSeedData).Assembly.GetManifestResourceStream(VenueSeedData.ResourceName)!;
        using var json = System.Text.Json.JsonDocument.Parse(stream);
        string[] details = ["setting", "vegetarian_options", "vegan_options", "gluten_free_options", "wheelchair_accessible"];

        Assert.All(json.RootElement.EnumerateArray(), venue =>
        {
            var hasDetails = details.Any(d => venue.TryGetProperty(d, out var value)
                                              && value.ValueKind != System.Text.Json.JsonValueKind.Null);
            var sources = venue.TryGetProperty("details_sources", out var list) ? list.GetArrayLength() : 0;
            Assert.True(!hasDetails || sources > 0, $"Venue {venue.GetProperty("id")} has details but no details_sources");
        });
    }

    [Fact]
    public void Manolita_is_also_open_on_thursday_night()
    {
        var venue = Venues.Single(v => v.Name == "Manolita");

        // Q de Festa: "Dij 00:00–05:00", the night from Thursday into Friday.
        Assert.Contains(venue.OpeningHours, h =>
            h.Day == DayOfWeek.Friday && h.Opens == new TimeOnly(0, 0) && h.Closes == new TimeOnly(5, 0));
        Assert.Equal(4, venue.OpeningHours.Count);
    }

    [Fact]
    public void Maracas_is_open_on_thursday_friday_and_saturday_nights()
    {
        var venue = Venues.Single(v => v.Name == "Maracas");

        // "Thursday 00:00–02:30" in the venue's listing is the night from Thursday into Friday.
        Assert.Equal(
            [(DayOfWeek.Friday, "00:00", "02:30"), (DayOfWeek.Saturday, "00:00", "03:00"), (DayOfWeek.Sunday, "00:00", "03:00")],
            venue.OpeningHours.Select(h => (h.Day, h.Opens.ToString("HH:mm"), h.Closes.ToString("HH:mm"))));
        Assert.Equal(VenueCategory.Nightclub, venue.Category);
        Assert.Equal(EntranceType.Unverified, venue.EntranceType);
    }

    [Fact]
    public void Fields_are_mapped()
    {
        var venue = Venues.Single(v => v.Name == "Pub Legend");  // bar, free, €1–10, Daily 18:00–03:00

        Assert.Equal(VenueCategory.Bar, venue.Category);
        Assert.Equal(EntranceType.Free, venue.EntranceType);
        Assert.Equal(1m, venue.MinSpend);
        Assert.Equal(10m, venue.MaxSpend);
        Assert.Equal(1, venue.PriceLevel);
        Assert.Equal(7, venue.OpeningHours.Count);
        Assert.All(venue.OpeningHours, h =>
        {
            Assert.Equal(new TimeOnly(18, 0), h.Opens);
            Assert.Equal(new TimeOnly(3, 0), h.Closes);
        });
    }

    [Theory]
    [InlineData("€10–20", 10, 20)]
    [InlineData("€5", 5, 5)]
    [InlineData("€0", 0, 0)]
    public void Spend_is_parsed(string text, int min, int max)
    {
        var (parsedMin, parsedMax) = VenueSeedData.ParseSpend(text);

        Assert.Equal((decimal)min, parsedMin);
        Assert.Equal((decimal)max, parsedMax);
    }

    [Theory]
    [InlineData(0, 0, 1)]
    [InlineData(1, 10, 1)]
    [InlineData(10, 20, 2)]
    [InlineData(20, 30, 3)]
    [InlineData(40, 80, 4)]
    public void Price_level_follows_the_typical_spend(int min, int max, int expected) =>
        Assert.Equal(expected, VenueSeedData.PriceLevelFor(min, max));

    [Fact]
    public void Split_shifts_and_day_ranges_become_one_row_per_day_and_slot()
    {
        var rows = VenueSeedData.ParseOpeningHours("Mon–Tue 13:00–16:00, 20:00–00:00; Wed closed").ToList();

        Assert.Equal(4, rows.Count);
        Assert.Contains(rows, h => h.Day == DayOfWeek.Tuesday && h.Opens == new TimeOnly(20, 0) && h.Closes == TimeOnly.MinValue);
        Assert.DoesNotContain(rows, h => h.Day == DayOfWeek.Wednesday);
    }

    [Fact]
    public void Day_ranges_can_wrap_around_the_week()
    {
        var rows = VenueSeedData.ParseOpeningHours("Sun–Mon 10:00–12:00").ToList();

        Assert.Equal(new[] { DayOfWeek.Sunday, DayOfWeek.Monday }, rows.Select(h => h.Day));
    }

    [Fact]
    public void Daily_means_every_day() =>
        Assert.Equal(7, VenueSeedData.ParseOpeningHours("Daily 09:00–00:00").Count());

    [Theory]
    [InlineData("Mon 13:00-16:00")]       // hyphen instead of en dash
    [InlineData("Someday 10:00–12:00")]
    [InlineData("Mon 25:00–26:00")]
    public void Unreadable_hours_are_rejected(string text) =>
        Assert.Throws<FormatException>(() => VenueSeedData.ParseOpeningHours(text).ToList());
}
