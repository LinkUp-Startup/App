using LinkUp.Api.Data.Entities;
using LinkUp.Api.Planning;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using LinkUp.Api.Data;

namespace LinkUp.Api.Tests;

/// <summary>The monthly change tokens of an account (#449), against the real database.</summary>
public sealed class ChangeTokenServiceTests(AuthApiFactory factory) : IClassFixture<AuthApiFactory>
{
    private sealed class Clock(DateTimeOffset now) : TimeProvider
    {
        public DateTimeOffset Now { get; set; } = now;

        public override DateTimeOffset GetUtcNow() => Now;
    }

    private static readonly DateTimeOffset MidJanuary = new(2027, 1, 15, 12, 0, 0, TimeSpan.Zero);

    private async Task<Guid> NewUserAsync(DateTimeOffset? premiumUntil = null) => await factory.WithDbAsync(async db =>
    {
        var user = new User
        {
            Id = Guid.NewGuid(),
            Email = $"{Guid.NewGuid():N}@example.com",
            PasswordHash = "x",
            DisplayName = "Ann",
            PremiumUntil = premiumUntil,
        };
        db.Users.Add(user);
        await db.SaveChangesAsync();
        return user.Id;
    });

    private async Task<SpendTokenResult> SpendAsync(Guid userId, Clock clock)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        return await new ChangeTokenService(scope.ServiceProvider.GetRequiredService<AppDbContext>(), clock)
            .SpendAsync(userId, CancellationToken.None);
    }

    private async Task RefundAsync(Guid userId, Clock clock)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        await new ChangeTokenService(scope.ServiceProvider.GetRequiredService<AppDbContext>(), clock)
            .RefundAsync(userId, CancellationToken.None);
    }

    private Task<int> LeftAsync(Guid userId, Clock clock) => factory.WithDbAsync(async db =>
        ChangeTokens.Left(await db.Users.SingleAsync(u => u.Id == userId), clock.Now));

    [Fact]
    public async Task A_free_account_can_spend_one_token_a_month()
    {
        var clock = new Clock(MidJanuary);
        var id = await NewUserAsync();

        Assert.Equal(new SpendTokenResult.Spent(0), await SpendAsync(id, clock));
        Assert.Equal(new SpendTokenResult.NoneLeft(false), await SpendAsync(id, clock));
    }

    [Fact]
    public async Task A_premium_account_can_spend_fifteen_tokens_a_month()
    {
        var clock = new Clock(MidJanuary);
        var id = await NewUserAsync(MidJanuary.AddDays(10));

        for (var i = 1; i <= 15; i++)
            Assert.Equal(new SpendTokenResult.Spent(15 - i), await SpendAsync(id, clock));

        Assert.Equal(new SpendTokenResult.NoneLeft(true), await SpendAsync(id, clock));
    }

    [Fact]
    public async Task The_balance_resets_at_the_start_of_the_month()
    {
        var clock = new Clock(MidJanuary);
        var id = await NewUserAsync();
        await SpendAsync(id, clock);
        Assert.Equal(0, await LeftAsync(id, clock));

        clock.Now = new DateTimeOffset(2027, 2, 2, 12, 0, 0, TimeSpan.Zero);

        Assert.Equal(1, await LeftAsync(id, clock));
        Assert.Equal(new SpendTokenResult.Spent(0), await SpendAsync(id, clock));
        Assert.Equal(new SpendTokenResult.NoneLeft(false), await SpendAsync(id, clock));
    }

    [Theory]
    [InlineData("2027-01-31T22:30:00Z", false)] // 23:30 in Lleida: still January
    [InlineData("2027-01-31T23:30:00Z", true)] // 00:30 on 1 February in Lleida
    public async Task The_month_changes_at_midnight_in_Lleida_not_in_UTC(string moment, bool newMonth)
    {
        var clock = new Clock(MidJanuary);
        var id = await NewUserAsync();
        await SpendAsync(id, clock);

        clock.Now = DateTimeOffset.Parse(moment);

        Assert.Equal(newMonth ? 1 : 0, await LeftAsync(id, clock));
    }

    [Fact]
    public void Summer_time_moves_the_month_change_an_hour_earlier()
    {
        // 30 June 22:30 UTC is 00:30 on 1 July in Lleida (UTC+2).
        Assert.Equal(new DateOnly(2027, 7, 1), ChangeTokens.MonthOf(DateTimeOffset.Parse("2027-06-30T22:30:00Z")));
        Assert.Equal(new DateOnly(2027, 6, 1), ChangeTokens.MonthOf(DateTimeOffset.Parse("2027-06-30T21:30:00Z")));
    }

    [Fact]
    public async Task Going_premium_during_the_month_adds_the_difference()
    {
        var clock = new Clock(MidJanuary);
        var id = await NewUserAsync();
        await SpendAsync(id, clock); // the free token

        await factory.WithDbAsync(async db =>
        {
            (await db.Users.SingleAsync(u => u.Id == id)).PremiumUntil = MidJanuary.AddDays(30);
            return await db.SaveChangesAsync();
        });

        Assert.Equal(14, await LeftAsync(id, clock));
        Assert.Equal(new SpendTokenResult.Spent(13), await SpendAsync(id, clock));
    }

    [Fact]
    public async Task Premium_running_out_goes_back_to_the_free_allowance()
    {
        var clock = new Clock(MidJanuary);
        var id = await NewUserAsync(MidJanuary.AddDays(5));
        Assert.Equal(15, await LeftAsync(id, clock));

        clock.Now = MidJanuary.AddDays(6);

        Assert.Equal(1, await LeftAsync(id, clock));
    }

    [Fact]
    public async Task Requests_at_the_same_moment_cannot_spend_more_than_the_balance()
    {
        var clock = new Clock(MidJanuary);
        var id = await NewUserAsync(MidJanuary.AddDays(10));

        var results = await Task.WhenAll(Enumerable.Range(0, 30).Select(_ => SpendAsync(id, clock)));

        Assert.Equal(15, results.OfType<SpendTokenResult.Spent>().Count());
        Assert.Equal(15, results.OfType<SpendTokenResult.NoneLeft>().Count());
        Assert.Equal(0, await LeftAsync(id, clock));
    }

    [Fact]
    public async Task A_refund_gives_one_token_back_and_never_goes_below_zero()
    {
        var clock = new Clock(MidJanuary);
        var id = await NewUserAsync();
        await SpendAsync(id, clock);

        await RefundAsync(id, clock);
        await RefundAsync(id, clock);

        Assert.Equal(1, await LeftAsync(id, clock));
        Assert.Equal(new SpendTokenResult.Spent(0), await SpendAsync(id, clock));
    }

    [Fact]
    public async Task An_account_that_does_not_exist_has_no_tokens()
    {
        var clock = new Clock(MidJanuary);

        Assert.IsType<SpendTokenResult.UnknownAccount>(await SpendAsync(Guid.NewGuid(), clock));
    }
}
