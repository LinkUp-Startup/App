using LinkUp.Api.Data.Entities;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace LinkUp.Api.Tests;

// What the database itself guarantees about answers (#359). Needs PostgreSQL: run `docker compose up -d` first
public sealed class GroupPlanAnswerPersistenceTests(AuthApiFactory factory) : IClassFixture<AuthApiFactory>
{
    private static readonly DateTimeOffset Evening = new(2026, 11, 20, 19, 0, 0, TimeSpan.Zero); // Npgsql only writes UTC

    private sealed record Setup(Guid RoundId, Guid[] PlanIds, Guid UserId);

    private Task<Setup> NewRoundAsync() => factory.WithDbAsync(async db =>
    {
        var user = new User { Email = $"{Guid.NewGuid():N}@example.com", PasswordHash = "hash", DisplayName = "Ann" };
        db.Users.Add(user);
        var group = new Group
        {
            Name = "Friday crew",
            CreatedAt = Evening,
            Members = [new GroupMember { UserId = user.Id, Role = GroupRole.Owner, JoinedAt = Evening }],
        };
        db.Groups.Add(group);
        var round = new GroupPlanRound
        {
            GroupId = group.Id,
            CreatedById = user.Id,
            GroupSize = 2,
            CreatedAt = Evening,
            Plans =
            [
                new Plan { Title = "Tapas and drinks", Summary = "Dinner, then a bar.", CreatedAt = Evening },
                new Plan { Title = "Bowling", Summary = "Games, then food.", CreatedAt = Evening.AddTicks(10) },
            ],
        };
        db.GroupPlanRounds.Add(round);
        await db.SaveChangesAsync();
        return new Setup(round.Id, [.. round.Plans.Select(p => p.Id)], user.Id);
    });

    private Task<int> AnswerAsync(Guid round, Guid user, Guid plan) => factory.WithDbAsync(db =>
    {
        db.GroupPlanAnswers.Add(new GroupPlanAnswer { GroupPlanRoundId = round, UserId = user, PlanId = plan, Going = true });
        return db.SaveChangesAsync();
    });

    private Task<List<GroupPlanAnswer>> StoredAsync(Setup setup) => factory.WithDbAsync(db =>
        db.GroupPlanAnswers.AsNoTracking().Where(a => a.GroupPlanRoundId == setup.RoundId).ToListAsync());

    // Asserts the database itself rejected the change, not some earlier error
    private static async Task AssertRejectedAsync(string sqlState, Func<Task> action)
    {
        var error = await Assert.ThrowsAnyAsync<Exception>(action);
        var postgres = Assert.IsType<PostgresException>(error as PostgresException ?? error.InnerException);
        Assert.Equal(sqlState, postgres.SqlState);
    }

    [Fact]
    public async Task An_answer_is_stored_with_the_times_filled_in()
    {
        var setup = await NewRoundAsync();
        await AnswerAsync(setup.RoundId, setup.UserId, setup.PlanIds[0]);

        var answer = Assert.Single(await StoredAsync(setup));

        Assert.True(answer.Going);
        Assert.NotEqual(default, answer.CreatedAt);
        Assert.Equal(answer.CreatedAt, answer.UpdatedAt);
    }

    [Fact]
    public async Task A_member_cannot_have_two_answers_in_a_round()
    {
        var setup = await NewRoundAsync();
        await AnswerAsync(setup.RoundId, setup.UserId, setup.PlanIds[0]);

        await AssertRejectedAsync(PostgresErrorCodes.UniqueViolation,
            () => AnswerAsync(setup.RoundId, setup.UserId, setup.PlanIds[1]));
    }

    [Fact]
    public async Task An_answer_must_reference_an_existing_round_member_and_plan()
    {
        var setup = await NewRoundAsync();

        await AssertRejectedAsync(PostgresErrorCodes.ForeignKeyViolation,
            () => AnswerAsync(Guid.NewGuid(), setup.UserId, setup.PlanIds[0]));
        await AssertRejectedAsync(PostgresErrorCodes.ForeignKeyViolation,
            () => AnswerAsync(setup.RoundId, Guid.NewGuid(), setup.PlanIds[0]));
        await AssertRejectedAsync(PostgresErrorCodes.ForeignKeyViolation,
            () => AnswerAsync(setup.RoundId, setup.UserId, Guid.NewGuid()));
    }

    [Fact]
    public async Task An_answer_cannot_be_changed_before_it_was_given()
    {
        var setup = await NewRoundAsync();
        await AnswerAsync(setup.RoundId, setup.UserId, setup.PlanIds[0]);

        await AssertRejectedAsync(PostgresErrorCodes.CheckViolation, () => factory.WithDbAsync(async db =>
        {
            var answer = await db.GroupPlanAnswers.SingleAsync(a => a.GroupPlanRoundId == setup.RoundId);
            answer.UpdatedAt = answer.CreatedAt.AddMinutes(-1);
            return await db.SaveChangesAsync();
        }));
    }

    [Fact]
    public async Task Deleting_a_plan_deletes_only_the_answers_about_it()
    {
        var setup = await NewRoundAsync();
        await AnswerAsync(setup.RoundId, setup.UserId, setup.PlanIds[0]);

        await factory.WithDbAsync(db => db.Plans.Where(p => p.Id == setup.PlanIds[1]).ExecuteDeleteAsync());
        Assert.Single(await StoredAsync(setup));

        await factory.WithDbAsync(db => db.Plans.Where(p => p.Id == setup.PlanIds[0]).ExecuteDeleteAsync());
        Assert.Empty(await StoredAsync(setup));
    }
}
