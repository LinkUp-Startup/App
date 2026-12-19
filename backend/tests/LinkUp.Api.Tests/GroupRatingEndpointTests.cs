using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using LinkUp.Api.Data.Entities;
using Microsoft.EntityFrameworkCore;

namespace LinkUp.Api.Tests;

// Needs PostgreSQL: run `docker compose up -d` first
public sealed class GroupRatingEndpointTests(AuthApiFactory factory) : IClassFixture<AuthApiFactory>
{
    private static readonly DateTimeOffset Evening = new(2026, 11, 6, 20, 0, 0, TimeSpan.FromHours(1));

    private sealed record Account(HttpClient Client, Guid Id);

    // A group of the given accounts (the first is the owner) with one round of two plans
    private sealed record Round(Guid GroupId, Guid RoundId, Guid PlanA, Guid PlanB);

    private async Task<Account> NewAccountAsync(string name = "Member")
    {
        using var anonymous = factory.CreateClient();
        using var response = await anonymous.PostAsJsonAsync("/api/auth/register", new
        {
            email = $"{Guid.NewGuid():N}@example.com", password = "correct-horse-battery", displayName = name,
        });
        var body = await ReadAsync(response, HttpStatusCode.Created);
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", body.GetProperty("accessToken").GetString());
        return new Account(client, body.GetProperty("user").GetProperty("id").GetGuid());
    }

    private Task<Round> NewRoundAsync(params Account[] members) => factory.WithDbAsync(async db =>
    {
        var now = DateTimeOffset.UtcNow;
        var group = new Group
        {
            Name = "Friday crew",
            CreatedAt = now,
            Members = [.. members.Select((m, i) => new GroupMember
            {
                UserId = m.Id, Role = i == 0 ? GroupRole.Owner : GroupRole.Member, JoinedAt = now.AddSeconds(i),
            })],
        };
        db.Groups.Add(group);
        var (planA, planB) = (Guid.NewGuid(), Guid.NewGuid());
        var round = new GroupPlanRound
        {
            GroupId = group.Id,
            CreatedById = members[0].Id,
            GroupSize = Math.Max(members.Length, 2),
            CreatedAt = now,
            Plans =
            [
                new Plan { SourcePlanId = planA, Title = "Tapas and drinks", Summary = "Dinner, then a bar.", CreatedAt = now },
                new Plan { SourcePlanId = planB, Title = "Bowling", Summary = "Games, then food.", CreatedAt = now.AddTicks(10) },
            ],
        };
        db.GroupPlanRounds.Add(round);
        await db.SaveChangesAsync();
        return new Round(group.Id, round.Id, planA, planB);
    });

    private static string Url(Round round, string path) => $"/api/groups/{round.GroupId}/rounds/{round.RoundId}/{path}";

    // A round whose vote is closed with plan A as the only winner
    private async Task<Round> NewDecidedRoundAsync(params Account[] members)
    {
        var round = await NewRoundAsync(members);
        await ReadAsync(await members[0].Client.PutAsJsonAsync(Url(round, "votes/me"), new { planId = round.PlanA }));
        await ReadAsync(await members[0].Client.PostAsync(Url(round, "close"), null));
        return round;
    }

    private static object Stop(int venueId, int position) => new
    {
        venue = new { id = venueId.ToString(), name = "ignored", category = "dinner", address = "ignored", latitude = 0, longitude = 0, priceLevel = (int?)null },
        startTime = Evening.AddHours(position * 2),
        endTime = Evening.AddHours(position * 2 + 1),
        estimatedCostPerPerson = (decimal?)12.5m,
        distanceKm = position == 0 ? 0 : 0.8,
    };

    // Saves the plan under its id, as following the group's plan does
    private async Task SaveAsync(Account who, Guid planId)
    {
        var venues = await factory.WithDbAsync(db =>
            db.Venues.OrderBy(v => v.Id).Select(v => v.Id).Take(3).ToArrayAsync());
        using var saved = await who.Client.PutAsJsonAsync($"/api/saved-plans/{planId}", new
        {
            id = planId.ToString(),
            title = "Tapas and drinks",
            summary = "Dinner, then a bar nearby.",
            items = venues.Select((venue, position) => Stop(venue, position)),
            estimatedCostPerPerson = (decimal?)25m,
            estimatedTotalCost = (decimal?)50m,
            totalDistanceKm = 1.6,
        });
        saved.EnsureSuccessStatusCode();
    }

    // Rates the stops of a plan already saved, in order; a stop rated before changes its rating
    private static async Task RateSavedAsync(Account who, Guid planId, params bool[] liked)
    {
        using var rated = await who.Client.PutAsJsonAsync($"/api/saved-plans/{planId}/ratings",
            new { ratings = liked.Select((l, position) => new { position, liked = l }) });
        rated.EnsureSuccessStatusCode();
    }

    // Saves the plan, then rates its stops in order
    private async Task RateAsync(Account who, Guid planId, params bool[] liked)
    {
        await SaveAsync(who, planId);
        await RateSavedAsync(who, planId, liked);
    }

    private static async Task<JsonElement> RatingAsync(Account who, Round round) =>
        await ReadAsync(await who.Client.GetAsync(Url(round, "rating")));

    private static async Task<JsonElement> ReadAsync(HttpResponseMessage response, HttpStatusCode expected = HttpStatusCode.OK)
    {
        using (response)
        {
            Assert.Equal(expected, response.StatusCode);
            return JsonDocument.Parse(await response.Content.ReadAsStringAsync()).RootElement.Clone();
        }
    }

    private static async Task AssertStatusAsync(HttpStatusCode expected, Task<HttpResponseMessage> request)
    {
        using var response = await request;
        Assert.Equal(expected, response.StatusCode);
    }

    private static double? Average(JsonElement rating) =>
        rating.GetProperty("averageLiked") is { ValueKind: JsonValueKind.Null } ? null : rating.GetProperty("averageLiked").GetDouble();

    [Fact]
    public async Task The_rating_needs_an_account()
    {
        var owner = await NewAccountAsync();
        var round = await NewDecidedRoundAsync(owner);
        using var anonymous = factory.CreateClient();

        await AssertStatusAsync(HttpStatusCode.Unauthorized, anonymous.GetAsync(Url(round, "rating")));
    }

    [Fact]
    public async Task The_owner_sees_the_average_of_the_members_ratings()
    {
        var (owner, ann, bob) = (await NewAccountAsync("Olga"), await NewAccountAsync("Ann"), await NewAccountAsync("Bob"));
        var round = await NewDecidedRoundAsync(owner, ann, bob);
        await RateAsync(owner, round.PlanA, true, true, true);
        // Ann rated only two stops: each member counts once, by the share of what they rated that they liked
        await RateAsync(ann, round.PlanA, true, false);

        var rating = await RatingAsync(owner, round);

        Assert.Equal(round.RoundId, rating.GetProperty("roundId").GetGuid());
        Assert.Equal(round.PlanA, rating.GetProperty("planId").GetGuid());
        Assert.Equal(0.75, Average(rating));
        Assert.Equal(2, rating.GetProperty("ratedCount").GetInt32());
        Assert.Equal(3, rating.GetProperty("memberCount").GetInt32());
    }

    [Fact]
    public async Task The_average_is_rounded_to_two_decimals()
    {
        var owner = await NewAccountAsync();
        var round = await NewDecidedRoundAsync(owner);
        await RateAsync(owner, round.PlanA, true, true, false);

        Assert.Equal(0.67, Average(await RatingAsync(owner, round)));
    }

    [Fact]
    public async Task Before_anyone_rates_there_is_no_average()
    {
        var (owner, ann) = (await NewAccountAsync(), await NewAccountAsync());
        var round = await NewDecidedRoundAsync(owner, ann);

        var rating = await RatingAsync(owner, round);

        Assert.Null(Average(rating));
        Assert.Equal(0, rating.GetProperty("ratedCount").GetInt32());
        Assert.Equal(2, rating.GetProperty("memberCount").GetInt32());
    }

    [Fact]
    public async Task Only_ratings_of_the_chosen_plan_by_current_members_count()
    {
        var (owner, ann, bob, stranger) =
            (await NewAccountAsync(), await NewAccountAsync(), await NewAccountAsync(), await NewAccountAsync());
        var round = await NewDecidedRoundAsync(owner, ann, bob);
        await RateAsync(owner, round.PlanA, true, true, true);
        // The plan that lost
        await RateAsync(ann, round.PlanB, false, false, false);
        // Someone outside the group with a plan saved under the same id
        await RateAsync(stranger, round.PlanA, false, false, false);
        // A member who rated and then left
        await RateAsync(bob, round.PlanA, false, false, false);
        await factory.WithDbAsync(db =>
            db.GroupMembers.Where(m => m.GroupId == round.GroupId && m.UserId == bob.Id).ExecuteDeleteAsync());

        var rating = await RatingAsync(owner, round);

        Assert.Equal(1, Average(rating));
        Assert.Equal(1, rating.GetProperty("ratedCount").GetInt32());
        Assert.Equal(2, rating.GetProperty("memberCount").GetInt32());
    }

    [Fact]
    public async Task Only_the_owner_can_see_the_rating()
    {
        var (owner, ann) = (await NewAccountAsync(), await NewAccountAsync());
        var round = await NewDecidedRoundAsync(owner, ann);
        await RateAsync(ann, round.PlanA, true, true, true);

        await AssertStatusAsync(HttpStatusCode.Forbidden, ann.Client.GetAsync(Url(round, "rating")));
    }

    [Fact]
    public async Task Outsiders_and_rounds_of_other_groups_are_not_found()
    {
        var (owner, outsider) = (await NewAccountAsync(), await NewAccountAsync());
        var round = await NewDecidedRoundAsync(owner);
        var other = await NewDecidedRoundAsync(owner);

        await AssertStatusAsync(HttpStatusCode.NotFound, outsider.Client.GetAsync(Url(round, "rating")));
        await AssertStatusAsync(HttpStatusCode.NotFound,
            owner.Client.GetAsync($"/api/groups/{round.GroupId}/rounds/{other.RoundId}/rating"));
        await AssertStatusAsync(HttpStatusCode.NotFound,
            owner.Client.GetAsync($"/api/groups/{round.GroupId}/rounds/{Guid.NewGuid()}/rating"));
    }

    [Fact]
    public async Task There_is_no_rating_while_the_vote_is_open()
    {
        var owner = await NewAccountAsync();
        var round = await NewRoundAsync(owner);

        var problem = await ReadAsync(await owner.Client.GetAsync(Url(round, "rating")), HttpStatusCode.Conflict);

        Assert.Equal("The group hasn't chosen a plan yet.", problem.GetProperty("title").GetString());
    }

    [Fact]
    public async Task Disliking_every_stop_is_an_average_of_zero_not_no_average()
    {
        var (owner, ann) = (await NewAccountAsync(), await NewAccountAsync());
        var round = await NewDecidedRoundAsync(owner, ann);
        await RateAsync(ann, round.PlanA, false, false, false);

        var rating = await RatingAsync(owner, round);

        Assert.Equal(0, Average(rating));
        Assert.Equal(1, rating.GetProperty("ratedCount").GetInt32());
    }

    [Fact]
    public async Task Following_the_plan_without_rating_it_is_not_rating_it()
    {
        var (owner, ann) = (await NewAccountAsync(), await NewAccountAsync());
        var round = await NewDecidedRoundAsync(owner, ann);
        await SaveAsync(ann, round.PlanA);

        var rating = await RatingAsync(owner, round);

        Assert.Null(Average(rating));
        Assert.Equal(0, rating.GetProperty("ratedCount").GetInt32());
    }

    [Fact]
    public async Task A_changed_rating_changes_the_average()
    {
        var (owner, ann) = (await NewAccountAsync(), await NewAccountAsync());
        var round = await NewDecidedRoundAsync(owner, ann);
        await RateAsync(ann, round.PlanA, true, true);
        Assert.Equal(1, Average(await RatingAsync(owner, round)));

        await RateSavedAsync(ann, round.PlanA, false, true);

        var rating = await RatingAsync(owner, round);
        Assert.Equal(0.5, Average(rating));
        Assert.Equal(1, rating.GetProperty("ratedCount").GetInt32());
    }

    [Fact]
    public async Task The_owner_rating_counts_like_any_member()
    {
        var (owner, ann) = (await NewAccountAsync(), await NewAccountAsync());
        var round = await NewDecidedRoundAsync(owner, ann);
        await RateAsync(owner, round.PlanA, false, false);
        await RateAsync(ann, round.PlanA, true, true);

        var rating = await RatingAsync(owner, round);

        Assert.Equal(0.5, Average(rating));
        Assert.Equal(2, rating.GetProperty("ratedCount").GetInt32());
    }

    [Fact]
    public async Task Members_are_refused_whatever_the_vote()
    {
        var (owner, ann) = (await NewAccountAsync(), await NewAccountAsync());
        var open = await NewRoundAsync(owner, ann);
        var decided = await NewDecidedRoundAsync(owner, ann);

        // Not "no plan yet" for an open vote: the rating is never theirs to see
        await AssertStatusAsync(HttpStatusCode.Forbidden, ann.Client.GetAsync(Url(open, "rating")));
        await AssertStatusAsync(HttpStatusCode.Forbidden, ann.Client.GetAsync(Url(decided, "rating")));
    }

    [Fact]
    public async Task When_the_owner_leaves_the_new_owner_sees_the_rating()
    {
        var (owner, ann, bob) = (await NewAccountAsync(), await NewAccountAsync(), await NewAccountAsync());
        var round = await NewRoundAsync(owner, ann, bob);
        // Everyone votes, so plan A stays the winner once the owner's vote no longer counts
        foreach (var member in new[] { owner, ann, bob })
            await ReadAsync(await member.Client.PutAsJsonAsync(Url(round, "votes/me"), new { planId = round.PlanA }));
        await ReadAsync(await owner.Client.PostAsync(Url(round, "close"), null));
        await RateAsync(owner, round.PlanA, true, true);
        await RateAsync(bob, round.PlanA, true, false);

        await AssertStatusAsync(HttpStatusCode.NoContent,
            owner.Client.DeleteAsync($"/api/groups/{round.GroupId}/members/{owner.Id}"));

        // Ann joined first, so she owns the group now. The one who left no longer counts, nor sees it
        var rating = await RatingAsync(ann, round);
        Assert.Equal(0.5, Average(rating));
        Assert.Equal(1, rating.GetProperty("ratedCount").GetInt32());
        Assert.Equal(2, rating.GetProperty("memberCount").GetInt32());
        await AssertStatusAsync(HttpStatusCode.NotFound, owner.Client.GetAsync(Url(round, "rating")));
    }

    [Theory]
    [InlineData("tie")]
    [InlineData("nobody voted")]
    public async Task A_closed_vote_without_one_winner_has_no_rating(string outcome)
    {
        var (owner, ann) = (await NewAccountAsync(), await NewAccountAsync());
        var round = await NewRoundAsync(owner, ann);
        if (outcome == "tie")
        {
            await ReadAsync(await owner.Client.PutAsJsonAsync(Url(round, "votes/me"), new { planId = round.PlanA }));
            await ReadAsync(await ann.Client.PutAsJsonAsync(Url(round, "votes/me"), new { planId = round.PlanB }));
        }
        await ReadAsync(await owner.Client.PostAsync(Url(round, "close"), null));
        await RateAsync(ann, round.PlanA, true, true);

        await AssertStatusAsync(HttpStatusCode.Conflict, owner.Client.GetAsync(Url(round, "rating")));
    }
}
