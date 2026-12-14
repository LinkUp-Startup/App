using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using LinkUp.Api.Data.Entities;
using Microsoft.EntityFrameworkCore;

namespace LinkUp.Api.Tests;

// Needs PostgreSQL: run `docker compose up -d` first
public sealed class GroupAnswersEndpointTests(AuthApiFactory factory) : IClassFixture<AuthApiFactory>
{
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

    private static async Task VoteAsync(Account who, Round round, Guid planId) =>
        await ReadAsync(await who.Client.PutAsJsonAsync(Url(round, "votes/me"), new { planId }));

    private static async Task CloseAsync(Account owner, Round round) =>
        await ReadAsync(await owner.Client.PostAsync(Url(round, "close"), null));

    // A round whose vote is closed with plan A as the only winner
    private async Task<Round> NewDecidedRoundAsync(params Account[] members)
    {
        var round = await NewRoundAsync(members);
        await VoteAsync(members[0], round, round.PlanA);
        await CloseAsync(members[0], round);
        return round;
    }

    private static Task<HttpResponseMessage> AnswerAsync(Account who, Round round, bool going) =>
        who.Client.PutAsJsonAsync(Url(round, "answers/me"), new { going });

    private static async Task<JsonElement> AnswersAsync(Account who, Round round) =>
        await ReadAsync(await who.Client.GetAsync(Url(round, "answers")));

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

    private static bool? Going(JsonElement value) => value.ValueKind == JsonValueKind.Null ? null : value.GetBoolean();

    private static (Guid, bool?)[] Members(JsonElement answers) =>
        [.. answers.GetProperty("members").EnumerateArray()
            .Select(m => (m.GetProperty("userId").GetGuid(), Going(m.GetProperty("going"))))];

    [Fact]
    public async Task Answering_needs_an_account()
    {
        var owner = await NewAccountAsync();
        var round = await NewDecidedRoundAsync(owner);
        using var anonymous = factory.CreateClient();

        await AssertStatusAsync(HttpStatusCode.Unauthorized, anonymous.GetAsync(Url(round, "answers")));
        await AssertStatusAsync(HttpStatusCode.Unauthorized,
            anonymous.PutAsJsonAsync(Url(round, "answers/me"), new { going = true }));
    }

    [Fact]
    public async Task Members_answer_and_everyone_sees_who_is_in()
    {
        var (owner, ann, bob) = (await NewAccountAsync("Olga"), await NewAccountAsync("Ann"), await NewAccountAsync("Bob"));
        var round = await NewDecidedRoundAsync(owner, ann, bob);

        var before = await AnswersAsync(ann, round);
        Assert.Equal(round.PlanA, before.GetProperty("chosenPlanId").GetGuid());
        Assert.Equal(0, before.GetProperty("goingCount").GetInt32());
        Assert.Equal([(owner.Id, null), (ann.Id, null), (bob.Id, null)], Members(before));

        await ReadAsync(await AnswerAsync(owner, round, going: true));
        var afterAnn = await ReadAsync(await AnswerAsync(ann, round, going: false));
        Assert.False(Going(afterAnn.GetProperty("myAnswer")));

        var seenByBob = await AnswersAsync(bob, round);
        Assert.Equal(round.RoundId, seenByBob.GetProperty("roundId").GetGuid());
        Assert.Equal([(owner.Id, true), (ann.Id, false), (bob.Id, null)], Members(seenByBob));
        Assert.Equal(1, seenByBob.GetProperty("goingCount").GetInt32());
        Assert.Null(Going(seenByBob.GetProperty("myAnswer")));
        Assert.Equal(["Olga", "Ann", "Bob"],
            seenByBob.GetProperty("members").EnumerateArray().Select(m => m.GetProperty("displayName").GetString()));
    }

    [Fact]
    public async Task A_member_can_change_their_answer_and_still_has_one()
    {
        var owner = await NewAccountAsync();
        var round = await NewDecidedRoundAsync(owner);

        await ReadAsync(await AnswerAsync(owner, round, going: true));
        await ReadAsync(await AnswerAsync(owner, round, going: true));
        var changed = await ReadAsync(await AnswerAsync(owner, round, going: false));

        Assert.False(Going(changed.GetProperty("myAnswer")));
        Assert.Equal(0, changed.GetProperty("goingCount").GetInt32());
        var stored = Assert.Single(await factory.WithDbAsync(db => db.GroupPlanAnswers.AsNoTracking()
            .Where(a => a.GroupPlanRoundId == round.RoundId).ToListAsync()));
        Assert.False(stored.Going);
        Assert.True(stored.UpdatedAt > stored.CreatedAt);
    }

    [Theory]
    [InlineData("open")]
    [InlineData("tie")]
    [InlineData("no votes")]
    public async Task There_is_nothing_to_answer_without_a_chosen_plan(string vote)
    {
        var (owner, ann) = (await NewAccountAsync(), await NewAccountAsync());
        var round = await NewRoundAsync(owner, ann);
        if (vote != "no votes")
        {
            // An open vote that everyone agrees on is still open: votes can change.
            await VoteAsync(owner, round, round.PlanA);
            await VoteAsync(ann, round, vote == "tie" ? round.PlanB : round.PlanA);
        }
        if (vote != "open") await CloseAsync(owner, round);

        await AssertStatusAsync(HttpStatusCode.Conflict, AnswerAsync(ann, round, going: true));

        var answers = await AnswersAsync(ann, round);
        Assert.Equal(JsonValueKind.Null, answers.GetProperty("chosenPlanId").ValueKind);
        Assert.Equal([(owner.Id, null), (ann.Id, null)], Members(answers));
    }

    [Fact]
    public async Task An_answer_must_say_going_or_not()
    {
        var owner = await NewAccountAsync();
        var round = await NewDecidedRoundAsync(owner);

        await AssertStatusAsync(HttpStatusCode.BadRequest,
            owner.Client.PutAsJsonAsync(Url(round, "answers/me"), new { }));
        await AssertStatusAsync(HttpStatusCode.BadRequest,
            owner.Client.PutAsJsonAsync(Url(round, "answers/me"), new { going = (bool?)null }));
        Assert.Null(Going((await AnswersAsync(owner, round)).GetProperty("myAnswer")));
    }

    [Fact]
    public async Task Only_members_find_the_round_and_only_through_its_own_group()
    {
        var (owner, outsider) = (await NewAccountAsync(), await NewAccountAsync());
        var (round, other) = (await NewDecidedRoundAsync(owner), await NewDecidedRoundAsync(owner));
        var wrongGroup = round with { GroupId = other.GroupId };

        await AssertStatusAsync(HttpStatusCode.NotFound, outsider.Client.GetAsync(Url(round, "answers")));
        await AssertStatusAsync(HttpStatusCode.NotFound, AnswerAsync(outsider, round, going: true));
        await AssertStatusAsync(HttpStatusCode.NotFound, owner.Client.GetAsync(Url(wrongGroup, "answers")));
        await AssertStatusAsync(HttpStatusCode.NotFound, AnswerAsync(owner, wrongGroup, going: true));
    }

    [Fact]
    public async Task A_member_who_leaves_is_no_longer_listed_or_counted()
    {
        var (owner, ann) = (await NewAccountAsync(), await NewAccountAsync());
        var round = await NewDecidedRoundAsync(owner, ann);
        await ReadAsync(await AnswerAsync(ann, round, going: true));

        await LeaveAsync(ann, round);

        var answers = await AnswersAsync(owner, round);
        Assert.Equal([(owner.Id, null)], Members(answers));
        Assert.Equal(0, answers.GetProperty("goingCount").GetInt32());
    }

    [Fact]
    public async Task Answers_do_not_carry_over_when_the_chosen_plan_changes()
    {
        // A wins with 2 votes to 1. When both A voters leave, B is the chosen plan.
        var (owner, ann, bob, cas) =
            (await NewAccountAsync(), await NewAccountAsync(), await NewAccountAsync(), await NewAccountAsync());
        var round = await NewRoundAsync(owner, ann, bob, cas);
        await VoteAsync(owner, round, round.PlanB);
        await VoteAsync(ann, round, round.PlanA);
        await VoteAsync(bob, round, round.PlanA);
        await CloseAsync(owner, round);
        await ReadAsync(await AnswerAsync(cas, round, going: true));

        await LeaveAsync(ann, round);
        await LeaveAsync(bob, round);

        var answers = await AnswersAsync(cas, round);
        Assert.Equal(round.PlanB, answers.GetProperty("chosenPlanId").GetGuid());
        Assert.Equal([(owner.Id, null), (cas.Id, null)], Members(answers));

        // Answering again is about the new plan
        var again = await ReadAsync(await AnswerAsync(cas, round, going: true));
        Assert.Equal([(owner.Id, null), (cas.Id, true)], Members(again));
    }

    [Fact]
    public async Task Deleting_the_round_or_an_account_deletes_its_answers()
    {
        var (owner, ann) = (await NewAccountAsync(), await NewAccountAsync());
        var round = await NewDecidedRoundAsync(owner, ann);
        await ReadAsync(await AnswerAsync(owner, round, going: true));
        await ReadAsync(await AnswerAsync(ann, round, going: true));
        Task<List<Guid>> StoredAsync() => factory.WithDbAsync(db => db.GroupPlanAnswers
            .Where(a => a.GroupPlanRoundId == round.RoundId).Select(a => a.UserId).ToListAsync());

        await factory.WithDbAsync(db => db.Users.Where(u => u.Id == ann.Id).ExecuteDeleteAsync());
        Assert.Equal([owner.Id], await StoredAsync());

        await factory.WithDbAsync(db => db.GroupPlanRounds.Where(r => r.Id == round.RoundId).ExecuteDeleteAsync());
        Assert.Empty(await StoredAsync());
    }

    private static Task LeaveAsync(Account who, Round round) =>
        AssertStatusAsync(HttpStatusCode.NoContent, who.Client.DeleteAsync($"/api/groups/{round.GroupId}/members/{who.Id}"));
}
