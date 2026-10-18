using System.Text;
using System.Text.Json;
using Action_Delay_API_Core.Jobs.AI;
using Action_Delay_API_Core.Models.CloudflareAPI.AI;
using Action_Delay_API_Core.Models.Local;
using Microsoft.Extensions.Options;
using Xunit;

namespace Action_Delay_API_Core_Tests.Jobs.AI;

/// <summary>
/// Every model in the Workers AI catalog (October 2026) gets a request format, except partner
/// models, which are billed per request and skipped. The payload checks pin the formats that were
/// verified against the live AI Worker, including which models must not get max_tokens.
/// </summary>
public class AIJobConfigsTests
{
    private readonly AIJobConfigs _configs = new(Options.Create(new LocalConfig { AI = new AIConfig { Enabled = true } }));

    public static TheoryData<string, string, bool> Catalog => new()
    {
        { "@cf/deepgram/flux", "Automatic Speech Recognition", true },
        { "@cf/deepgram/nova-3", "Automatic Speech Recognition", true },
        { "@cf/openai/whisper", "Automatic Speech Recognition", false },
        { "@cf/openai/whisper-large-v3-turbo", "Automatic Speech Recognition", false },
        { "@cf/openai/whisper-tiny-en", "Automatic Speech Recognition", false },
        { "@cf/pipecat-ai/smart-turn-v2", "Dumb Pipe", false },
        { "@cf/microsoft/resnet-50", "Image Classification", false },
        { "@cf/llava-hf/llava-1.5-7b-hf", "Image-to-Text", false },
        { "@cf/moondream/moondream3.1-9B-A2B", "Image-to-Text", false },
        { "@cf/baai/bge-reranker-base", "Text Classification", false },
        { "@cf/huggingface/distilbert-sst-2-int8", "Text Classification", false },
        { "@cf/baai/bge-base-en-v1.5", "Text Embeddings", false },
        { "@cf/baai/bge-large-en-v1.5", "Text Embeddings", false },
        { "@cf/baai/bge-m3", "Text Embeddings", false },
        { "@cf/baai/bge-small-en-v1.5", "Text Embeddings", false },
        { "@cf/google/embeddinggemma-300m", "Text Embeddings", false },
        { "@cf/pfnet/plamo-embedding-1b", "Text Embeddings", false },
        { "@cf/qwen/qwen3-embedding-0.6b", "Text Embeddings", false },
        { "@cf/aisingapore/gemma-sea-lion-v4-27b-it", "Text Generation", false },
        { "@cf/cloudflare/clef", "Text Generation", false },
        { "@cf/cloudflare/clef-flash", "Text Generation", false },
        { "@cf/cloudflare/clef-omni", "Text Generation", false },
        { "@cf/daily-co/phonellm-mini-alpha-2", "Text Generation", false },
        { "@cf/deepseek-ai/deepseek-r1-distill-qwen-32b", "Text Generation", false },
        { "@cf/deepseek-ai/deepseek-v4-flash-0731", "Text Generation", false },
        { "@cf/deepseek-ai/deepseek-v4-pro-0813", "Text Generation", false },
        { "@cf/google/gemma-2b-it-lora", "Text Generation", false },
        { "@cf/google/gemma-4-26b-a4b-it", "Text Generation", false },
        { "@cf/google/gemma-7b-it-lora", "Text Generation", false },
        { "@cf/ibm-granite/granite-4.0-h-micro", "Text Generation", false },
        { "@cf/meta-llama/llama-2-7b-chat-hf-lora", "Text Generation", false },
        { "@cf/meta/llama-3.1-8b-instruct-fp8", "Text Generation", false },
        { "@cf/meta/llama-3.2-11b-vision-instruct", "Text Generation", false },
        { "@cf/meta/llama-3.2-1b-instruct", "Text Generation", false },
        { "@cf/meta/llama-3.2-3b-instruct", "Text Generation", false },
        { "@cf/meta/llama-3.3-70b-instruct-fp8-fast", "Text Generation", false },
        { "@cf/meta/llama-4-scout-17b-16e-instruct", "Text Generation", false },
        { "@cf/meta/llama-guard-3-8b", "Text Generation", false },
        { "@cf/mistral/mistral-7b-instruct-v0.2-lora", "Text Generation", false },
        { "@cf/mistralai/mistral-small-3.1-24b-instruct", "Text Generation", false },
        { "@cf/moonshotai/kimi-k2.6", "Text Generation", false },
        { "@cf/moonshotai/kimi-k2.7-code", "Text Generation", false },
        { "@cf/nvidia/nemotron-3-120b-a12b", "Text Generation", false },
        { "@cf/openai/gpt-oss-120b", "Text Generation", false },
        { "@cf/openai/gpt-oss-20b", "Text Generation", false },
        { "@cf/qwen/qwen2.5-coder-32b-instruct", "Text Generation", false },
        { "@cf/qwen/qwen3-30b-a3b-fp8", "Text Generation", false },
        { "@cf/qwen/qwen3.8-27b", "Text Generation", false },
        { "@cf/qwen/qwq-32b", "Text Generation", false },
        { "@cf/swiss-ai/apertus-v1.5-8b", "Text Generation", false },
        { "@cf/utter-project/eurollm-9b-it", "Text Generation", false },
        { "@cf/zai-org/glm-4.7-flash", "Text Generation", false },
        { "@cf/zai-org/glm-5.2", "Text Generation", false },
        { "@cf/zai-org/glm-5.3", "Text Generation", false },
        { "@cf/zai-org/glm-5.3-flash", "Text Generation", false },
        { "@cf/black-forest-labs/flux-1-schnell", "Text-to-Image", false },
        { "@cf/black-forest-labs/flux-2-dev", "Text-to-Image", true },
        { "@cf/black-forest-labs/flux-2-klein-4b", "Text-to-Image", true },
        { "@cf/black-forest-labs/flux-2-klein-9b", "Text-to-Image", true },
        { "@cf/bytedance/stable-diffusion-xl-lightning", "Text-to-Image", false },
        { "@cf/leonardo/lucid-origin", "Text-to-Image", true },
        { "@cf/leonardo/phoenix-1.0", "Text-to-Image", true },
        { "@cf/lykon/dreamshaper-8-lcm", "Text-to-Image", false },
        { "@cf/runwayml/stable-diffusion-v1-5-inpainting", "Text-to-Image", false },
        { "@cf/stabilityai/stable-diffusion-xl-base-1.0", "Text-to-Image", false },
        { "@cf/deepgram/aura-1", "Text-to-Speech", true },
        { "@cf/deepgram/aura-2-en", "Text-to-Speech", true },
        { "@cf/deepgram/aura-2-es", "Text-to-Speech", true },
        { "@cf/myshell-ai/melotts", "Text-to-Speech", false },
        { "@cf/ai4bharat/indictrans2-en-indic-1B", "Translation", false },
        { "@cf/meta/m2m100-1.2b", "Translation", false },
    };

    private static AIGetModelsResponse.AIGetModelsResponseDTO Model(string name, string task, bool partner = false) => new()
    {
        Id = Guid.NewGuid().ToString(),
        Name = name,
        Task = new AIGetModelsResponse.Task { Id = Guid.NewGuid().ToString(), Name = task },
        Properties = partner
            ? [new AIGetModelsResponse.AIModelResponseProperty { PropertyId = "partner", Value = JsonDocument.Parse("\"true\"").RootElement }]
            : [],
    };

    private static JsonElement Body(AIJobConfig config) => JsonDocument.Parse(Encoding.UTF8.GetString(config.Content!)).RootElement;

    [Theory]
    [MemberData(nameof(Catalog))]
    public void EveryNonPartnerModelHasAFormat_PartnerModelsAreSkipped(string name, string task, bool partner)
    {
        var config = _configs.GetConfig(Model(name, task, partner));

        if (partner)
        {
            Assert.Null(config);
            return;
        }
        Assert.NotNull(config);
        Assert.Equal(name, config!.ModelName);
        Assert.NotNull(config.Content);
        Assert.NotEmpty(config.Content!);
    }

    [Fact]
    public void PartnerFlag_AsJsonBoolean_IsAlsoSkipped()
    {
        var model = Model("@cf/some/partner-model", "Text Generation");
        model.Properties = [new AIGetModelsResponse.AIModelResponseProperty { PropertyId = "partner", Value = JsonDocument.Parse("true").RootElement }];
        Assert.Null(_configs.GetConfig(model));
    }

    [Fact]
    public void UnknownTaskWithoutAnEntry_IsNotRun()
    {
        Assert.Null(_configs.GetConfig(Model("@cf/acme/new-thing", "Object Detection")));
    }

    [Fact]
    public void GenericTextGeneration_StreamsMessagesWith100Tokens()
    {
        var config = _configs.GetConfig(Model("@cf/acme/brand-new-llm", "Text Generation"))!;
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
        var config = _configs.GetConfig(Model(name, "Text Generation"))!;
        var body = Body(config);
        Assert.Equal("json", config.OutputType);
        Assert.Null(config.MaxTokens); // CLEF rejects max_tokens ("Extra inputs are not permitted").
        Assert.Equal(selector, body.GetProperty("model").GetString());
        Assert.Equal("noul", body.GetProperty("questions").GetProperty("computers").GetProperty("type").GetString());
        Assert.False(string.IsNullOrEmpty(body.GetProperty("state").GetString()));
    }

    [Theory]
    [InlineData("@cf/openai/gpt-oss-120b")]
    [InlineData("@cf/openai/gpt-oss-20b")]
    public void GptOss_UsesTheResponsesApiWithAnOutputCap(string name)
    {
        var config = _configs.GetConfig(Model(name, "Text Generation"))!;
        var body = Body(config);
        Assert.Null(config.MaxTokens); // Ignored by the Responses API; uncapped answers time out.
        Assert.Equal(100, body.GetProperty("max_output_tokens").GetInt32());
        Assert.Equal(name, body.GetProperty("model").GetString());
        Assert.Equal(1, body.GetProperty("input").GetArrayLength());
    }

    [Fact]
    public void FluxSchnell_ChecksTheImageField_WithoutMaxTokens()
    {
        var config = _configs.GetConfig(Model("@cf/black-forest-labs/flux-1-schnell", "Text-to-Image"))!;
        Assert.Equal("JsonCheckFieldStr", config.OutputType);
        Assert.Equal("image", config.OutputTypeCheck);
        Assert.Null(config.MaxTokens); // flux-1-schnell rejects unknown properties.
    }

    [Fact]
    public void Moondream_SendsADataUriAndReadsTheStream()
    {
        var config = _configs.GetConfig(Model("@cf/moondream/moondream3.1-9B-A2B", "Image-to-Text"))!;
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
        Assert.Equal("stream", _configs.GetConfig(Model(name, "Text-to-Image"))!.OutputType);
    }

    [Fact]
    public void Reranker_SendsAQueryAndContexts()
    {
        var body = Body(_configs.GetConfig(Model("@cf/baai/bge-reranker-base", "Text Classification"))!);
        Assert.False(string.IsNullOrEmpty(body.GetProperty("query").GetString()));
        Assert.Equal(2, body.GetProperty("contexts").GetArrayLength());
    }

    [Fact]
    public void SmartTurn_SendsBase64Wav()
    {
        var config = _configs.GetConfig(Model("@cf/pipecat-ai/smart-turn-v2", "Dumb Pipe"))!;
        var audio = Convert.FromBase64String(Body(config).GetProperty("audio").GetString()!);
        Assert.Equal("RIFF", Encoding.ASCII.GetString(audio, 0, 4));
        Assert.Null(config.MaxTokens);
    }

    [Fact]
    public void IndicTrans_TargetsHindi()
    {
        var body = Body(_configs.GetConfig(Model("@cf/ai4bharat/indictrans2-en-indic-1B", "Translation"))!);
        Assert.Equal("hin_Deva", body.GetProperty("target_language").GetString());
        Assert.False(string.IsNullOrEmpty(body.GetProperty("text").GetString()));
    }
}
