using System.Text;
using System.Text.Json;
using Action_Delay_API_Core.Jobs.AI;
using Action_Delay_API_Core.Models.Local;
using Microsoft.Extensions.Options;
using Xunit;

namespace Action_Delay_API_Core_Tests.Jobs.AI;

/// <summary>
/// The job runs exactly the models listed in AIJobConfigs (Cloudflare's catalog API isn't read).
/// Every listed model must build a request; partner (billed), access-gated and undeployed models
/// must not be listed. The payload checks pin the formats verified against the live AI Worker,
/// including which models must not get max_tokens.
/// </summary>
public class AIJobConfigsTests
{
    private readonly AIJobConfigs _configs = new(Options.Create(new LocalConfig { AI = new AIConfig { Enabled = true } }));

    public static TheoryData<string> Listed()
    {
        var data = new TheoryData<string>();
        foreach (var name in new AIJobConfigs(Options.Create(new LocalConfig())).ModelNames) data.Add(name);
        return data;
    }

    private AIJobConfig Config(string name) => _configs.GetConfig(name)!;

    private static JsonElement Body(AIJobConfig config) => JsonDocument.Parse(Encoding.UTF8.GetString(config.Content!)).RootElement;

    [Theory]
    [MemberData(nameof(Listed))]
    public void EveryListedModelBuildsARequest(string name)
    {
        var config = _configs.GetConfig(name);
        Assert.NotNull(config);
        Assert.Equal(name, config!.ModelName);
        Assert.NotEmpty(config.Content!);
    }

    [Fact]
    public void ListIsUniqueAndCoversTheVerifiedModels()
    {
        var names = _configs.ModelNames;
        Assert.Equal(names.Count, names.Distinct(StringComparer.OrdinalIgnoreCase).Count());
        foreach (var expected in new[]
                 {
                     "@cf/baai/bge-reranker-base", "@cf/cloudflare/clef", "@cf/cloudflare/clef-flash", "@cf/cloudflare/clef-omni",
                     "@cf/pipecat-ai/smart-turn-v2", "@cf/ai4bharat/indictrans2-en-indic-1B", "@cf/moondream/moondream3.1-9B-A2B",
                     "@cf/qwen/qwen3-30b-a3b-fp8", "@cf/daily-co/phonellm-mini-alpha-2", "@cf/cloudflare/clairic",
                     "@cf/meta/llama-3.1-70b-instruct", "@cf/meta/llama-3.1-8b-instruct-fast",
                 })
            Assert.Contains(expected, names);
    }

    [Theory]
    [InlineData("@cf/deepgram/nova-3")]
    [InlineData("@cf/deepgram/aura-2-en")]
    [InlineData("@cf/deepgram/flux")]
    [InlineData("@cf/leonardo/phoenix-1.0")]
    [InlineData("@cf/leonardo/lucid-origin")]
    [InlineData("@cf/black-forest-labs/flux-2-dev")]
    [InlineData("@cf/black-forest-labs/flux-2-klein-4b")]
    [InlineData("@cf/swiss-ai/apertus-v1.5-8b")] // "This account is not allowed to access"
    [InlineData("@cf/utter-project/eurollm-9b-it")] // "AI model does not have config"
    public void PartnerGatedAndUndeployedModelsAreNotListed(string name)
    {
        Assert.DoesNotContain(name, _configs.ModelNames);
        Assert.Null(_configs.GetConfig(name));
    }

    [Fact]
    public void GenericTextGeneration_StreamsMessagesWith100Tokens()
    {
        var config = Config("@cf/meta/llama-3.1-8b-instruct-fp8");
        Assert.Equal("raw", config.Input);
        Assert.Equal("buffereventstream", config.OutputType);
        Assert.Equal(100, config.MaxTokens);
        Assert.Equal(2, Body(config).GetProperty("messages").GetArrayLength());
    }

    [Theory]
    [InlineData("@cf/cloudflare/clef", "clef")]
    [InlineData("@cf/cloudflare/clef-flash", "clef-flash")]
    [InlineData("@cf/cloudflare/clef-omni", "clef-omni")]
    public void Clef_SendsItsSelectorAndAQuestion_WithoutMaxTokens(string name, string selector)
    {
        var config = Config(name);
        var body = Body(config);
        Assert.Equal("json", config.OutputType);
        Assert.Null(config.MaxTokens); // CLEF rejects max_tokens ("Extra inputs are not permitted").
        Assert.Equal(selector, body.GetProperty("model").GetString());
        Assert.Equal("noul", body.GetProperty("questions").GetProperty("computers").GetProperty("type").GetString());
        Assert.False(string.IsNullOrEmpty(body.GetProperty("state").GetString()));
    }

    [Fact]
    public void Clairic_SendsItsSelectorAndOneDatetimeField_WithoutMaxTokens()
    {
        var config = Config("@cf/cloudflare/clairic");
        var body = Body(config);
        Assert.Equal("json", config.OutputType);
        Assert.Null(config.MaxTokens); // Like CLEF, rejects max_tokens.
        Assert.Equal("clairic", body.GetProperty("model").GetString());
        Assert.Equal("datetime", body.GetProperty("fields").GetProperty("time").GetProperty("type").GetString());
        Assert.False(string.IsNullOrEmpty(body.GetProperty("state").GetString()));
    }

    [Theory]
    [InlineData("@cf/openai/gpt-oss-120b")]
    [InlineData("@cf/openai/gpt-oss-20b")]
    public void GptOss_UsesTheResponsesApiWithAnOutputCap(string name)
    {
        var config = Config(name);
        var body = Body(config);
        Assert.Null(config.MaxTokens); // Ignored by the Responses API; uncapped answers time out.
        Assert.Equal(100, body.GetProperty("max_output_tokens").GetInt32());
        Assert.Equal(name, body.GetProperty("model").GetString());
        Assert.Equal(1, body.GetProperty("input").GetArrayLength());
    }

    [Fact]
    public void FluxSchnell_ChecksTheImageField_WithoutMaxTokens()
    {
        var config = Config("@cf/black-forest-labs/flux-1-schnell");
        Assert.Equal("JsonCheckFieldStr", config.OutputType);
        Assert.Equal("image", config.OutputTypeCheck);
        Assert.Null(config.MaxTokens); // flux-1-schnell rejects unknown properties.
    }

    [Fact]
    public void Moondream_SendsADataUriAndReadsTheStream()
    {
        var config = Config("@cf/moondream/moondream3.1-9B-A2B");
        var body = Body(config);
        Assert.Equal("stream", config.OutputType); // It always answers as an event stream.
        Assert.Null(config.MaxTokens);
        Assert.Equal("query", body.GetProperty("task").GetString());
        Assert.StartsWith("data:image/jpeg;base64,", body.GetProperty("image").GetString());
    }

    [Theory]
    [InlineData("@cf/lykon/dreamshaper-8-lcm")]
    [InlineData("@cf/bytedance/stable-diffusion-xl-lightning")]
    [InlineData("@cf/stabilityai/stable-diffusion-xl-base-1.0")]
    [InlineData("@cf/runwayml/stable-diffusion-v1-5-inpainting")]
    public void BinaryImageModels_ReadTheWholeStream(string name)
    {
        // A PNG stream serialized as "json" is {}, a success that never checked an image came back.
        Assert.Equal("stream", Config(name).OutputType);
    }

    [Fact]
    public void Reranker_SendsAQueryAndContexts()
    {
        var body = Body(Config("@cf/baai/bge-reranker-base"));
        Assert.False(string.IsNullOrEmpty(body.GetProperty("query").GetString()));
        Assert.Equal(2, body.GetProperty("contexts").GetArrayLength());
    }

    [Fact]
    public void SmartTurn_SendsBase64Wav()
    {
        var config = Config("@cf/pipecat-ai/smart-turn-v2");
        var audio = Convert.FromBase64String(Body(config).GetProperty("audio").GetString()!);
        Assert.Equal("RIFF", Encoding.ASCII.GetString(audio, 0, 4));
        Assert.Null(config.MaxTokens);
    }

    [Fact]
    public void IndicTrans_TargetsHindi()
    {
        var body = Body(Config("@cf/ai4bharat/indictrans2-en-indic-1B"));
        Assert.Equal("hin_Deva", body.GetProperty("target_language").GetString());
        Assert.False(string.IsNullOrEmpty(body.GetProperty("text").GetString()));
    }

    [Theory]
    [MemberData(nameof(Listed))]
    public void EveryListedModelHasAShortDescription(string name)
    {
        var description = _configs.Describe(name);
        Assert.False(string.IsNullOrWhiteSpace(description));
        Assert.True(description!.Length <= 90, $"{name}: {description.Length} chars");
        Assert.Equal(description, Config(name).Description);
    }

    private static readonly HashSet<string> TextGenerators = new(StringComparer.OrdinalIgnoreCase)
    {
        "@cf/meta/llama-guard-3-8b", "@cf/meta/llama-3.2-11b-vision-instruct", "@cf/llava-hf/llava-1.5-7b-hf",
    };

    [Theory]
    [MemberData(nameof(Listed))]
    public void MaxTokens_OnlyGoesToTextGenerators(string name)
    {
        var config = Config(name);
        // Chat models stream with the shared 100-token budget; gpt-oss caps via max_output_tokens instead.
        var expected = config.OutputType == "buffereventstream" || TextGenerators.Contains(name) ? 100 : (int?)null;
        Assert.Equal(expected, config.MaxTokens);
    }

    [Theory]
    [InlineData("@cf/google/gemma-2b-it-lora")]
    [InlineData("@cf/meta/llama-3.2-11b-vision-instruct")]
    public void FormerlyJsonChatModels_NowStream(string name)
    {
        Assert.Equal("buffereventstream", Config(name).OutputType);
    }

    [Fact]
    public void LlamaGuard_StaysJson()
    {
        // Rejects stream: "8001: Invalid input".
        Assert.Equal("json", Config("@cf/meta/llama-guard-3-8b").OutputType);
    }

    [Theory]
    [InlineData("@cf/lykon/dreamshaper-8-lcm", "num_steps", 20)]
    [InlineData("@cf/bytedance/stable-diffusion-xl-lightning", "num_steps", 20)]
    [InlineData("@cf/stabilityai/stable-diffusion-xl-base-1.0", "num_steps", 20)]
    [InlineData("@cf/runwayml/stable-diffusion-v1-5-inpainting", "num_steps", 20)]
    [InlineData("@cf/black-forest-labs/flux-1-schnell", "steps", 4)]
    public void ImageSteps_ArePinnedAtTheModelDefault(string name, string field, int steps)
    {
        var config = Config(name);
        Assert.Equal("raw", config.Input);
        Assert.Equal(steps, Body(config).GetProperty(field).GetInt32());
    }

    [Fact]
    public void Splay_SpreadsStartsAcrossTheWindow()
    {
        Assert.Equal(TimeSpan.Zero, WorkersAIJob.SplayOffset(0, 61));
        Assert.True(WorkersAIJob.SplayOffset(60, 61) < WorkersAIJob.SplayWindow);
        Assert.True(WorkersAIJob.SplayOffset(30, 61) > WorkersAIJob.SplayOffset(29, 61));
        Assert.Equal(TimeSpan.Zero, WorkersAIJob.SplayOffset(0, 1));
    }
}
