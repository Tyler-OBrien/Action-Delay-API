using System.Text.Json.Serialization;

namespace Action_Delay_API_Core.Models.BunnyAPI.Shield
{
    /// <summary>Body of PATCH /shield/waf/custom-rule/{id}. Bunny accepts only letters and digits in the name and description.</summary>
    public class BunnyShieldCustomWafRuleRequest
    {
        [JsonPropertyName("ruleName")]
        public string RuleName { get; set; } = "";

        [JsonPropertyName("ruleDescription")]
        public string RuleDescription { get; set; } = "";

        [JsonPropertyName("ruleConfiguration")]
        public BunnyShieldCustomWafRuleConfiguration RuleConfiguration { get; set; } = new();
    }

    public class BunnyShieldCustomWafRuleConfiguration
    {
        public const int ActionBlock = 1;
        public const int OperatorContains = 2;

        [JsonPropertyName("actionType")]
        public int ActionType { get; set; } = ActionBlock;

        /// <summary>Variable name to its optional selector, e.g. QUERY_STRING with an empty selector.</summary>
        [JsonPropertyName("variableTypes")]
        public Dictionary<string, string> VariableTypes { get; set; } = new();

        [JsonPropertyName("operatorType")]
        public int OperatorType { get; set; } = OperatorContains;

        [JsonPropertyName("severityType")]
        public int SeverityType { get; set; }

        [JsonPropertyName("transformationTypes")]
        public int[] TransformationTypes { get; set; } = Array.Empty<int>();

        [JsonPropertyName("value")]
        public string Value { get; set; } = "";
    }
}
