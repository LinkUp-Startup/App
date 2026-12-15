using System.Net;
using System.Text.Json;
using LinkUp.Api.Data.Seed;

namespace LinkUp.Api.Tests;

// Needs PostgreSQL: run 'docker compose up -d' first
public sealed class VenuesEndpointTests(AuthApiFactory factory) : IClassFixture<AuthApiFactory>
{
    private readonly HttpClient _client = factory.CreateClient();

    private async Task<JsonElement> GetJsonAsync(string url)
    {
        var response = await _client.GetAsync(url);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return JsonDocument.Parse(await response.Content.ReadAsStringAsync()).RootElement.Clone();
    }

    [Fact]
    public async Task List_returns_every_seeded_venue_ordered_by_id()
    {
        var expected = VenueSeedData.Load();

        var venues = await GetJsonAsync("/api/venues");

        var ids = venues.EnumerateArray().Select(v => v.GetProperty("id").GetInt32()).ToList();
        Assert.Equal(expected.Select(v => v.Id).Order(), ids);
        Assert.Equal(
            expected.Sum(v => v.OpeningHours.Count),
            venues.EnumerateArray().Sum(v => v.GetProperty("openingHours").GetArrayLength()));
    }

    [Fact]
    public async Task Single_venue_has_all_fields()
    {
        var venue = await GetJsonAsync("/api/venues/6"); // Pub Legend: bar, free, €1–10, Daily 18:00–03:00

        Assert.Equal("Pub Legend", venue.GetProperty("name").GetString());
        Assert.Equal("bar", venue.GetProperty("category").GetString());
        Assert.Equal("free", venue.GetProperty("entranceType").GetString());
        Assert.Equal(1m, venue.GetProperty("minSpend").GetDecimal());
        Assert.Equal(10m, venue.GetProperty("maxSpend").GetDecimal());
        Assert.Equal(1, venue.GetProperty("priceLevel").GetInt32());
        Assert.True(venue.GetProperty("isActive").GetBoolean());

        var hours = venue.GetProperty("openingHours").EnumerateArray().ToList();
        Assert.Equal(7, hours.Count);
        Assert.Equal("monday", hours[0].GetProperty("day").GetString()); // Monday first
        Assert.StartsWith("18:00", hours[0].GetProperty("opens").GetString());
        Assert.StartsWith("03:00", hours[0].GetProperty("closes").GetString());
    }

    [Fact]
    public async Task Single_venue_has_its_details_and_null_for_unknown_ones()
    {
        // Pub Legend: indoor, vegetarian dishes, wheelchair accessible; vegan and gluten-free unknown
        var venue = await GetJsonAsync("/api/venues/6");

        Assert.Equal("indoor", venue.GetProperty("setting").GetString());
        Assert.True(venue.GetProperty("vegetarianOptions").GetBoolean());
        Assert.Equal(JsonValueKind.Null, venue.GetProperty("veganOptions").ValueKind);
        Assert.Equal(JsonValueKind.Null, venue.GetProperty("glutenFreeOptions").ValueKind);
        Assert.True(venue.GetProperty("wheelchairAccessible").GetBoolean());
    }

    [Fact]
    public async Task Every_venue_has_the_details_of_the_dataset()
    {
        var expected = VenueSeedData.Load().ToDictionary(v => v.Id);

        var venues = await GetJsonAsync("/api/venues");

        foreach (var venue in venues.EnumerateArray())
        {
            var source = expected[venue.GetProperty("id").GetInt32()];
            Assert.Equal(source.WheelchairAccessible, NullableBool(venue.GetProperty("wheelchairAccessible")));
            Assert.Equal(source.VegetarianOptions, NullableBool(venue.GetProperty("vegetarianOptions")));
            Assert.Equal(source.Setting is null, venue.GetProperty("setting").ValueKind == JsonValueKind.Null);
        }
    }

    private static bool? NullableBool(JsonElement element) =>
        element.ValueKind == JsonValueKind.Null ? null : element.GetBoolean();

    [Theory]
    [InlineData("/api/venues/9999")]
    [InlineData("/api/venues/abc")]
    public async Task Unknown_venue_is_404(string url)
    {
        var response = await _client.GetAsync(url);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }
}