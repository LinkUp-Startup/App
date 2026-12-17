using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Text;
using System.Text.Json;
using LinkUp.Api.Data.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;
using static LinkUp.Api.Tests.GroupTestApi;

namespace LinkUp.Api.Tests;

/// <summary>
/// Who's coming (#359) the way the app uses it: friends make a group, generate plans, vote, close the vote and answer,
/// all through the API. The rules of a single request are in GroupAnswersEndpointTests.
/// </summary>
public sealed class GroupAnswersFlowTests(AuthApiFactory factory) : IClassFixture<AuthApiFactory>
{
    private static readonly object PlanRequest = new
    {
        preferences = new
        {
            budgetPerPerson = 30,
            groupSize = 2,
            activities = new[] { "drinks" },
            startTime = "2026-10-30T20:00:00Z",
            endTime = "2026-10-31T02:00:00Z",
            maxDistanceKm = 3,
            transport = new[] { "walking" },
        },
    };

    private async Task<(Account Ann, Account Bob, Guid GroupId)> NewGroupAsync()
    {
        var (ann, bob) = (await NewAccountAsync(factory), await NewAccountAsync(factory));
        await BefriendAsync(ann, bob);
        return (ann, bob, await CreateGroupAsync(ann, "Friday crew", bob));
    }

    // Generates plans, votes for the first one and closes the vote: that plan is the chosen one.
    private static async Task<(string Url, Guid PlanId)> DecideAsync(Account owner, Guid groupId)
    {
        var round = await JsonAsync(await owner.Client.PostAsJsonAsync($"/api/groups/{groupId}/plans/generate", PlanRequest));
        var url = $"/api/groups/{groupId}/rounds/{round.GetProperty("id").GetGuid()}";
        var planId = round.GetProperty("plans")[0].GetProperty("id").GetGuid();
        await JsonAsync(await owner.Client.PutAsJsonAsync($"{url}/votes/me", new { planId }));
        await JsonAsync(await owner.Client.PostAsync($"{url}/close", null));
        return (url, planId);
    }

    private static Task<HttpResponseMessage> PutAnswerAsync(Account who, string url, bool going) =>
        who.Client.PutAsJsonAsync($"{url}/answers/me", new { going });

    private static async Task<JsonElement> AnswersAsync(Account who, string url) =>
        await JsonAsync(await who.Client.GetAsync($"{url}/answers"));

    private static (Guid, bool?)[] Members(JsonElement answers) =>
        [.. answers.GetProperty("members").EnumerateArray().Select(m => (
            m.GetProperty("userId").GetGuid(),
            m.GetProperty("going") is { ValueKind: not JsonValueKind.Null } going ? going.GetBoolean() : (bool?)null))];

    [Fact]
    public async Task Friends_choose_a_plan_and_everyone_sees_who_is_in()
    {
        var (ann, bob, groupId) = await NewGroupAsync();
        var (url, planId) = await DecideAsync(ann, groupId);

        await JsonAsync(await PutAnswerAsync(ann, url, going: true));
        await JsonAsync(await PutAnswerAsync(bob, url, going: false));
        await JsonAsync(await PutAnswerAsync(bob, url, going: true));

        foreach (var member in new[] { ann, bob })
        {
            var answers = await AnswersAsync(member, url);
            Assert.Equal(planId, answers.GetProperty("chosenPlanId").GetGuid());
            Assert.Equal(2, answers.GetProperty("goingCount").GetInt32());
            Assert.True(answers.GetProperty("myAnswer").GetBoolean());
            Assert.Equal([(ann.Id, true), (bob.Id, true)], Members(answers));
        }

        // The plan the answers are about is the winner the group page shows
        var plans = await JsonAsync(await bob.Client.GetAsync($"/api/groups/{groupId}/plans"));
        Assert.Equal([planId], plans.GetProperty("rounds")[0].GetProperty("winnerPlanIds").EnumerateArray().Select(w => w.GetGuid()));
    }

    [Fact]
    public async Task Each_round_has_its_own_answers()
    {
        var (ann, bob, groupId) = await NewGroupAsync();
        var (friday, _) = await DecideAsync(ann, groupId);
        var (saturday, _) = await DecideAsync(ann, groupId);

        await JsonAsync(await PutAnswerAsync(bob, friday, going: true));
        await JsonAsync(await PutAnswerAsync(bob, saturday, going: false));

        Assert.Equal([(ann.Id, null), (bob.Id, true)], Members(await AnswersAsync(ann, friday)));
        Assert.Equal([(ann.Id, null), (bob.Id, false)], Members(await AnswersAsync(ann, saturday)));
    }

    [Fact]
    public async Task Someone_added_after_the_vote_can_answer_too()
    {
        var (ann, bob, groupId) = await NewGroupAsync();
        var (url, _) = await DecideAsync(ann, groupId);
        var cas = await NewAccountAsync(factory);
        await BefriendAsync(ann, cas);
        await AssertStatusAsync(HttpStatusCode.NotFound, PutAnswerAsync(cas, url, going: true));

        await AssertStatusAsync(HttpStatusCode.NoContent,
            ann.Client.PostAsync($"/api/groups/{groupId}/members/{cas.Id}", null));
        await JsonAsync(await PutAnswerAsync(cas, url, going: true));

        Assert.Equal([(ann.Id, null), (bob.Id, null), (cas.Id, true)], Members(await AnswersAsync(ann, url)));
    }

    [Fact]
    public async Task A_member_who_comes_back_still_has_their_answer()
    {
        var (ann, bob, groupId) = await NewGroupAsync();
        var (url, _) = await DecideAsync(ann, groupId);
        await JsonAsync(await PutAnswerAsync(bob, url, going: true));

        await AssertStatusAsync(HttpStatusCode.NoContent, ann.Client.DeleteAsync($"/api/groups/{groupId}/members/{bob.Id}"));
        // No longer a member: can't see or answer
        await AssertStatusAsync(HttpStatusCode.NotFound, bob.Client.GetAsync($"{url}/answers"));
        await AssertStatusAsync(HttpStatusCode.NotFound, PutAnswerAsync(bob, url, going: false));
        Assert.Equal([(ann.Id, null)], Members(await AnswersAsync(ann, url)));

        await AssertStatusAsync(HttpStatusCode.NoContent, ann.Client.PostAsync($"/api/groups/{groupId}/members/{bob.Id}", null));
        Assert.Equal([(ann.Id, null), (bob.Id, true)], Members(await AnswersAsync(ann, url)));
    }

    [Fact]
    public async Task Answering_several_times_at_once_stores_one_answer()
    {
        var (ann, _, groupId) = await NewGroupAsync();
        var (url, _) = await DecideAsync(ann, groupId);

        var responses = await Task.WhenAll(Enumerable.Range(0, 6).Select(i => PutAnswerAsync(ann, url, going: i % 2 == 0)));

        Assert.All(responses, r => Assert.Equal(HttpStatusCode.OK, r.StatusCode));
        Assert.Equal(1, await factory.WithDbAsync(db => db.GroupPlanAnswers.CountAsync(a => a.UserId == ann.Id)));
    }

    [Fact]
    public async Task A_plan_without_a_generated_id_is_answered_by_its_stored_id()
    {
        var (ann, _, groupId) = await NewGroupAsync();
        var (url, sourceId) = await DecideAsync(ann, groupId);
        var storedId = await factory.WithDbAsync(async db =>
        {
            var plan = await db.Plans.SingleAsync(p => p.SourcePlanId == sourceId);
            plan.SourcePlanId = null;
            await db.SaveChangesAsync();
            return plan.Id;
        });

        var answers = await JsonAsync(await PutAnswerAsync(ann, url, going: true));

        Assert.Equal(storedId, answers.GetProperty("chosenPlanId").GetGuid());
        Assert.True(answers.GetProperty("myAnswer").GetBoolean());
    }

    [Theory]
    [InlineData(null)]
    [InlineData("not-a-guid")]
    public async Task A_valid_token_that_names_no_account_is_unauthorized(string? subject)
    {
        var (ann, _, groupId) = await NewGroupAsync();
        var (url, _) = await DecideAsync(ann, groupId);
        // Right key, issuer and audience, not expired, but no usable account
        var token = new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
        {
            Issuer = TestJwt.Issuer,
            Audience = TestJwt.Audience,
            Subject = new ClaimsIdentity(subject is null ? [] : [new Claim("sub", subject)]),
            Expires = DateTime.UtcNow.AddMinutes(10),
            SigningCredentials = new SigningCredentials(
                new SymmetricSecurityKey(Encoding.UTF8.GetBytes(TestJwt.SigningKey)), SecurityAlgorithms.HmacSha256),
        });
        using var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);

        await AssertStatusAsync(HttpStatusCode.Unauthorized, client.GetAsync($"{url}/answers"));
        await AssertStatusAsync(HttpStatusCode.Unauthorized, client.PutAsJsonAsync($"{url}/answers/me", new { going = true }));
    }
}
