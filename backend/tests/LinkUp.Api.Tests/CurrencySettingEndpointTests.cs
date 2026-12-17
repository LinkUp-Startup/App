using System.Net;
using System.Net.Http.Json;
using Microsoft.EntityFrameworkCore;
using static LinkUp.Api.Tests.GroupTestApi;

namespace LinkUp.Api.Tests;

/// <summary>The currency setting (#317): premium only, stored on the account, euros always allowed.</summary>
public sealed class CurrencySettingEndpointTests(AuthApiFactory factory) : IClassFixture<AuthApiFactory>
{
    private Task SetPremiumUntilAsync(Account account, DateTimeOffset until) => factory.WithDbAsync(async db =>
    {
        (await db.Users.SingleAsync(u => u.Id == account.Id)).PremiumUntil = until;
        return await db.SaveChangesAsync();
    });

    private static Task<HttpResponseMessage> SetAsync(Account account, string currency) =>
        account.Client.PutAsJsonAsync("/api/users/me/currency", new { currency });

    [Fact]
    public async Task A_new_account_shows_prices_in_euros()
    {
        var account = await NewAccountAsync(factory);

        var me = await JsonAsync(await account.Client.GetAsync("/api/auth/me"));

        Assert.Equal("EUR", me.GetProperty("currency").GetString());
    }

    [Fact]
    public async Task A_premium_account_picks_a_currency_and_keeps_it()
    {
        var account = await NewAccountAsync(factory);
        await SetPremiumUntilAsync(account, DateTimeOffset.UtcNow.AddDays(30));

        var updated = await JsonAsync(await SetAsync(account, "USD"));

        Assert.Equal("USD", updated.GetProperty("currency").GetString());
        Assert.Equal("USD", (await JsonAsync(await account.Client.GetAsync("/api/auth/me"))).GetProperty("currency").GetString());
    }

    [Fact]
    public async Task A_free_account_gets_a_clear_error()
    {
        var account = await NewAccountAsync(factory);

        var problem = await JsonAsync(await SetAsync(account, "GBP"), HttpStatusCode.Forbidden);

        Assert.Equal("premium_required", problem.GetProperty("code").GetString());
        Assert.Equal("Prices in your currency are a premium feature.", problem.GetProperty("title").GetString());
    }

    [Fact]
    public async Task Anyone_can_go_back_to_euros()
    {
        var account = await NewAccountAsync(factory);
        await SetPremiumUntilAsync(account, DateTimeOffset.UtcNow.AddDays(30));
        await JsonAsync(await SetAsync(account, "JPY"));
        await SetPremiumUntilAsync(account, DateTimeOffset.UtcNow.AddMinutes(-1));

        var updated = await JsonAsync(await SetAsync(account, "EUR"));

        Assert.Equal("EUR", updated.GetProperty("currency").GetString());
        Assert.Null(await factory.WithDbAsync(db => db.Users.Where(u => u.Id == account.Id).Select(u => u.Currency).SingleAsync()));
    }

    [Theory]
    [InlineData("XYZ")]
    [InlineData("usd")]
    [InlineData("")]
    public async Task An_unsupported_code_is_rejected(string currency)
    {
        var account = await NewAccountAsync(factory);
        await SetPremiumUntilAsync(account, DateTimeOffset.UtcNow.AddDays(30));

        var response = await SetAsync(account, currency);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Without_a_login_it_is_401()
    {
        using var anonymous = factory.CreateClient();

        var response = await anonymous.PutAsJsonAsync("/api/users/me/currency", new { currency = "USD" });

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }
}
