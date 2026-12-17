namespace LinkUp.Api.Data.Entities;

// Whether a member is going to the plan their group chose (#357). A member has at most one answer per round and can
// change it (the row is updated, not added). A member who hasn't answered has no row.
public sealed class GroupPlanAnswer
{
    public Guid GroupPlanRoundId { get; set; }

    public Guid UserId { get; set; }

    // The plan the answer is about: the chosen one when the member answered. The chosen plan can still change after
    // the vote is closed (the votes of members who leave stop counting), and an answer about another plan then no
    // longer counts. The database only checks that the plan exists; the answer service checks the rest.
    public Guid PlanId { get; set; }

    public bool Going { get; set; }

    public DateTimeOffset CreatedAt { get; set; }

    // When the answer was last changed. The same as CreatedAt until it is.
    public DateTimeOffset UpdatedAt { get; set; }
}
