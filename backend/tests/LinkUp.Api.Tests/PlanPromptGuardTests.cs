using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using LinkUp.Api.Dtos;
using LinkUp.Api.Planning;

namespace LinkUp.Api.Tests;

/// <summary>
/// Guards for the words the AI is given (#363): a change to them needs a new prompt version and a look at the cost,
/// and they must not grow without anyone noticing, since every word is paid for in every request (#362).
/// </summary>
public sealed class PlanPromptGuardTests
{
    private static readonly HashSet<int> Avoid = new() { 1, 2 };
    private static readonly HashSet<int> None = new();

    /// <summary>Every shape of the instructions: plain, and each kind with and without targets and venues to avoid.</summary>
    private static Dictionary<string, string> Variants() => new()
    {
        ["plain"] = PlanPrompt.InstructionsFor(null),
        ["lessWalking"] = PlanPrompt.InstructionsFor(new PlanTweak(PlanTweakKind.LessWalking, None)),
        ["cheaper"] = PlanPrompt.InstructionsFor(new PlanTweak(PlanTweakKind.Cheaper, None)),
        ["different"] = PlanPrompt.InstructionsFor(new PlanTweak(PlanTweakKind.Different, None)),
        ["lessWalking+targets+avoid"] =
            PlanPrompt.InstructionsFor(new PlanTweak(PlanTweakKind.LessWalking, Avoid, 20m, 1.0)),
        ["cheaper+targets+avoid"] = PlanPrompt.InstructionsFor(new PlanTweak(PlanTweakKind.Cheaper, Avoid, 20m, 1.0)),
        ["different+avoid"] = PlanPrompt.InstructionsFor(new PlanTweak(PlanTweakKind.Different, Avoid)),
    };

    /// <summary>The same on every checkout: line endings depend on how git wrote the source file.</summary>
    private static string Fingerprint(string text) => Convert.ToHexString(
        SHA256.HashData(Encoding.UTF8.GetBytes(text.Replace("\r\n", "\n"))))[..12];

    // When this test fails, the instructions changed. Bump PlanPrompt.Version, run both versions against the real AI as
    // docs/ai-prompt-cost.md describes, and then put the new version and fingerprints here.
    private const string ExpectedVersion = "plans-v8";

    private static readonly Dictionary<string, string> ExpectedFingerprints = new()
    {
        ["plain"] = "7255F7F246B3",
        ["lessWalking"] = "9317B5B6A840",
        ["cheaper"] = "13AF375005E4",
        ["different"] = "A3528D2D1796",
        ["lessWalking+targets+avoid"] = "5B0DC52EE542",
        ["cheaper+targets+avoid"] = "9B1453287040",
        ["different+avoid"] = "C466D5365866",
    };

    [Fact]
    public void Changing_the_instructions_needs_a_new_prompt_version()
    {
        var actual = Variants().ToDictionary(v => v.Key, v => Fingerprint(v.Value));

        Assert.Equal(ExpectedVersion, PlanPrompt.Version);
        Assert.Equal(ExpectedFingerprints, actual);
    }

    // About 2,200 characters of plain instructions came to roughly 3,800 input tokens with the venues, which is
    // within the Sprint 0 estimate. The limits leave a little room; raising them is a decision about cost.
    [Fact]
    public void The_plain_instructions_stay_within_their_size_budget()
    {
        Assert.InRange(PlanPrompt.InstructionsFor(null).Length, 1, 2_500);
    }

    [Fact]
    public void A_tweak_adds_at_most_a_short_paragraph_per_rule()
    {
        var plain = PlanPrompt.InstructionsFor(null).Length;

        foreach (var (name, text) in Variants().Where(v => v.Key != "plain"))
        {
            Assert.True(text.Length > plain, $"{name} adds nothing to the plain instructions");
            Assert.True(text.Length - plain <= 1_100, $"{name} adds {text.Length - plain} characters, over the budget of 1,100");
        }
    }

    [Fact]
    public void A_plain_request_does_not_pay_for_the_words_about_tweaks()
    {
        var plain = PlanPrompt.InstructionsFor(null);

        foreach (var word in new[] { "`tweak`", "avoidVenueIds", "`lessWalking`", "`cheaper`", "`different`", "targetMax" })
            Assert.DoesNotContain(word, plain);
    }

    [Fact]
    public void The_rules_are_numbered_one_after_the_other_with_the_tweak_rules_at_the_end()
    {
        var all = Variants()["cheaper+targets+avoid"];

        var numbers = Regex.Matches(all, @"(?m)^(\d+)\. ").Select(m => int.Parse(m.Groups[1].Value)).ToArray();

        Assert.Equal(Enumerable.Range(1, 15), numbers);
        Assert.True(all.IndexOf("\n14. `tweak`", StringComparison.Ordinal) > PlanPrompt.Instructions.Length - 1);
        Assert.True(all.IndexOf("\n15. `avoidVenueIds`", StringComparison.Ordinal) > all.IndexOf("\n14. ", StringComparison.Ordinal));
    }
}
