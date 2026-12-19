using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using LinkUp.Api.Services;
using Microsoft.EntityFrameworkCore;

namespace LinkUp.Api.Tests;

/// <summary>
/// Prices in your currency (#315, #318): which currencies exist, and how the choice lives on the account. The setting's
/// basic rules are in CurrencySettingEndpointTests, the rates in ExchangeRatesTests.
/// </summary>
public sealed class CurrencyTests(AuthApiFactory factory) : IClassFixture<AuthApiFactory>
{
    private const string Password = "correct-horse-battery";

    // The currencies Frankfurter serves (the European Central Bank's reference rates), as fetched for #316.
    private static readonly string[] EcbCurrencies =
    [
        "AUD", "BRL", "CAD", "CHF", "CNY", "CZK", "DKK", "GBP", "HKD", "HUF", "IDR", "ILS", "INR", "ISK", "JPY",
        "KRW", "MXN", "MYR", "NOK", "NZD", "PHP", "PLN", "RON", "SEK", "SGD", "THB", "TRY", "USD", "ZAR",
    ];

    public static TheoryData<string> Supported => new(Currencies.Supported.Order(StringComparer.Ordinal));

    private sealed record Account(HttpClient Client, Guid Id, string Email);

    private async Task<Account> NewAccountAsync(bool premium)
    {
        var email = $"{Guid.NewGuid():N}@example.com";
        using var anonymous = factory.CreateClient();
        var response = await anonymous.PostAsJsonAsync("/api/auth/register",
            new { email, password = Password, displayName = "Ann" });
        response.EnsureSuccessStatusCode();
        using var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        var account = new Account(
            WithToken(body.RootElement.GetProperty("accessToken").GetString()!),
            body.RootElement.GetProperty("user").GetProperty("id").GetGuid(), email);
        if (premium) await SetPremiumUntilAsync(account, DateTimeOffset.UtcNow.AddDays(30));
        return account;
    }

    private HttpClient WithToken(string token)
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return client;
    }

    private Task SetPremiumUntilAsync(Account account, DateTimeOffset until) => factory.WithDbAsync(async db =>
    {
        (await db.Users.SingleAsync(u => u.Id == account.Id)).PremiumUntil = until;
        return await db.SaveChangesAsync();
    });

    private static async Task<JsonElement> UserAfterAsync(Task<HttpResponseMessage> request)
    {
        using var response = await request;
        var body = await response.Content.ReadAsStringAsync();
        Assert.True(response.StatusCode == HttpStatusCode.OK, $"{response.StatusCode}: {body}");
        return JsonDocument.Parse(body).RootElement.Clone();
    }

    [Fact]
    public void The_supported_currencies_are_the_euro_and_the_central_bank_ones()
    {
        Assert.Equal(["EUR", .. EcbCurrencies], Currencies.Supported.Order(StringComparer.Ordinal).OrderBy(c => c != "EUR"));
    }

    [Theory]
    [InlineData("en")]
    [InlineData("es")]
    [InlineData("ca")]
    public void The_app_offers_exactly_the_currencies_the_server_accepts(string locale)
    {
        // currencyName checks the English catalog and looks up the label in the active locale.
        var path = Path.Combine(RepositoryRoot(), "app", "src", "i18n", "locales", $"{locale}.json");
        using var catalog = JsonDocument.Parse(File.ReadAllText(path));
        var currencies = catalog.RootElement.GetProperty("currencies").EnumerateObject().ToArray();
        var appCodes = currencies.Select(entry => entry.Name).Order(StringComparer.Ordinal);

        Assert.Equal(Currencies.Supported.Order(StringComparer.Ordinal), appCodes);
        Assert.All(currencies, entry => Assert.False(string.IsNullOrWhiteSpace(entry.Value.GetString()),
            $"Missing {locale} currency name for {entry.Name}"));
    }

    [Theory]
    [MemberData(nameof(Supported))]
    public async Task A_premium_account_can_choose_every_supported_currency(string currency)
    {
        var account = await NewAccountAsync(premium: true);

        var user = await UserAfterAsync(account.Client.PutAsJsonAsync("/api/users/me/currency", new { currency }));

        Assert.Equal(currency, user.GetProperty("currency").GetString());
    }

    [Fact]
    public async Task The_choice_comes_back_when_logging_in_again()
    {
        var account = await NewAccountAsync(premium: true);
        await UserAfterAsync(account.Client.PutAsJsonAsync("/api/users/me/currency", new { currency = "CHF" }));

        using var anonymous = factory.CreateClient();
        var login = await UserAfterAsync(anonymous.PostAsJsonAsync("/api/auth/login",
            new { email = account.Email, password = Password }));

        Assert.Equal("CHF", login.GetProperty("user").GetProperty("currency").GetString());
    }

    [Fact]
    public async Task When_premium_runs_out_the_choice_is_kept_but_only_euros_can_be_chosen()
    {
        var account = await NewAccountAsync(premium: true);
        await UserAfterAsync(account.Client.PutAsJsonAsync("/api/users/me/currency", new { currency = "SEK" }));
        await SetPremiumUntilAsync(account, DateTimeOffset.UtcNow.AddMinutes(-1));

        // Kept, so it comes back if premium is renewed; the app shows euros meanwhile because isPremium is false.
        var me = await UserAfterAsync(account.Client.GetAsync("/api/auth/me"));
        Assert.False(me.GetProperty("isPremium").GetBoolean());
        Assert.Equal("SEK", me.GetProperty("currency").GetString());

        using var refused = await account.Client.PutAsJsonAsync("/api/users/me/currency", new { currency = "NOK" });
        Assert.Equal(HttpStatusCode.Forbidden, refused.StatusCode);
        Assert.Equal("SEK", (await UserAfterAsync(account.Client.GetAsync("/api/auth/me"))).GetProperty("currency").GetString());

        // Renewed: the earlier choice is back without picking it again.
        await SetPremiumUntilAsync(account, DateTimeOffset.UtcNow.AddDays(30));
        var renewed = await UserAfterAsync(account.Client.GetAsync("/api/auth/me"));
        Assert.True(renewed.GetProperty("isPremium").GetBoolean());
        Assert.Equal("SEK", renewed.GetProperty("currency").GetString());
    }

    [Fact]
    public async Task One_account_s_currency_does_not_change_another_s()
    {
        var (a, b) = (await NewAccountAsync(premium: true), await NewAccountAsync(premium: true));

        await UserAfterAsync(a.Client.PutAsJsonAsync("/api/users/me/currency", new { currency = "JPY" }));

        Assert.Equal("EUR", (await UserAfterAsync(b.Client.GetAsync("/api/auth/me"))).GetProperty("currency").GetString());
    }

    [Fact]
    public async Task Choosing_a_currency_changes_no_stored_price()
    {
        var account = await NewAccountAsync(premium: true);
        var venueId = await factory.WithDbAsync(db => db.Venues.OrderBy(v => v.Id).Select(v => v.Id).FirstAsync());
        var id = Guid.NewGuid();
        var evening = new DateTimeOffset(2026, 12, 20, 20, 0, 0, TimeSpan.FromHours(1));
        using (var saved = await account.Client.PutAsJsonAsync($"/api/saved-plans/{id}", new
        {
            id = id.ToString(), title = "Dinner", summary = "Dinner.",
            items = new[]
            {
                new
                {
                    venue = new { id = venueId.ToString(), name = "x", category = "dinner", address = "x", latitude = 0, longitude = 0, priceLevel = (int?)null },
                    startTime = evening, endTime = evening.AddHours(2), estimatedCostPerPerson = (decimal?)12.5m, distanceKm = 0.0,
                },
            },
            estimatedCostPerPerson = (decimal?)12.5m, estimatedTotalCost = (decimal?)25m, totalDistanceKm = 0.0,
        }))
            saved.EnsureSuccessStatusCode();

        await UserAfterAsync(account.Client.PutAsJsonAsync("/api/users/me/currency", new { currency = "USD" }));

        // The API keeps returning euros; only the app converts.
        var plan = (await UserAfterAsync(account.Client.GetAsync("/api/saved-plans"))).GetProperty("plans")[0].GetProperty("plan");
        Assert.Equal(12.5m, plan.GetProperty("estimatedCostPerPerson").GetDecimal());
        Assert.Equal(25m, plan.GetProperty("estimatedTotalCost").GetDecimal());
    }

    private static string RepositoryRoot()
    {
        for (var dir = new DirectoryInfo(AppContext.BaseDirectory); dir is not null; dir = dir.Parent)
            if (Directory.Exists(Path.Combine(dir.FullName, "app", "src")) && Directory.Exists(Path.Combine(dir.FullName, "backend")))
                return dir.FullName;
        throw new InvalidOperationException("Can't find the repository root from " + AppContext.BaseDirectory);
    }
}
