using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Action_Delay_API_Core.Models.Local;
using Microsoft.Extensions.Options;
using NAudio.Wave;
using SkiaSharp;

namespace Action_Delay_API_Core.Jobs.AI
{

    public interface IAIJobConfigs
    {
        /// <summary>Every model the job runs, in a stable order.</summary>
        IReadOnlyList<string> ModelNames { get; }

        /// <summary>A fresh request (new random text/image/audio) for one model, or null if it isn't listed.</summary>
        AIJobConfig? GetConfig(string modelName);

        /// <summary>One short line on how the model is tested (shown on the site), or null if it isn't listed.</summary>
        string? Describe(string modelName);
    }

    /// <summary>
    /// The Workers AI models we probe and how to call each one through the AI Worker
    /// (scripts/workers-ai): the input shape (text / uint8array / raw JSON), the output handling,
    /// and the request body. This list is the source of truth; the job does not read Cloudflare's
    /// model catalog. Partner models (Deepgram, Leonardo, FLUX.2) are billed per request and left
    /// out, as are models the account can't use (apertus is access-gated, eurollm isn't deployed).
    ///
    /// Every payload here was checked against the live AI Worker. Two traps:
    /// - The Worker copies the maxTokens header into the body as max_tokens. Only text generators
    ///   get it: some models reject unknown properties (flux-1-schnell, CLEF), and the Responses
    ///   API ignores it (gpt-oss needs max_output_tokens).
    /// - Some models answer with a stream (moondream's events, the Stable Diffusion PNGs), which a
    ///   "json" output reports as {} without reading. They use the Worker's default stream path,
    ///   which reads the whole response and fails an empty one.
    /// </summary>
    public class AIJobConfigs : IAIJobConfigs
    {
        private readonly byte[] _sampleImage;
        private readonly byte[] _sampleAudio;
        private readonly Dictionary<string, Func<string, AIJobConfig>> _byName;
        private readonly List<string> _modelNames = new();
        private readonly Dictionary<string, string> _descriptions = new(StringComparer.OrdinalIgnoreCase);

        public AIJobConfigs(IOptions<LocalConfig> config)
        {
            _byName = BuildByName();
            if (config.Value.AI == null || config.Value.AI.Enabled == false)
                return;
            _sampleAudio = File.ReadAllBytes(File.Exists("Resources/sampleaudio.wav") ? "Resources/sampleaudio.wav" : "sampleaudio.wav");
            _sampleImage = File.ReadAllBytes(File.Exists("Resources/sampleimage.jpg") ? "Resources/sampleimage.jpg" : "sampleimage.jpg");
        }

        public IReadOnlyList<string> ModelNames => _modelNames;

        public string? Describe(string modelName) => _descriptions.GetValueOrDefault(modelName.Trim());

        public AIJobConfig? GetConfig(string modelName)
        {
            return _byName.TryGetValue(modelName.Trim(), out var build) ? build(modelName.Trim()) : null;
        }

        // One line per model on how it's tested, shown on the site. Sample inputs: a ~20-word
        // timestamped paragraph, a 480x502 photo and a 2-second 16 kHz speech clip, both lightly noised
        // each run, so no response can come from a cache.
        private const string ChatDescription = "Streams a reply to a ~20-word prompt, capped at 100 tokens; latency is the full reply.";
        private const string EmbedDescription = "Embeds one ~20-word paragraph.";
        private const string TranscribeDescription = "Transcribes a 2-second speech clip.";
        private const string ImageDescription = "Generates one image at 20 steps; reads the whole PNG.";
        private const string ClefDescription = "Answers one yes/no question about a ~20-word paragraph.";

        private Dictionary<string, Func<string, AIJobConfig>> BuildByName()
        {
            // Records insertion order, so ModelNames reads like this file.
            var map = new OrderedRegistry(_modelNames, _descriptions);

            // Text generation with special inputs

            map.Add("@cf/meta/llama-3.2-11b-vision-instruct", "Streams a reply about a 480x502 photo, capped at 100 tokens.", m => Raw(m, new
            {
                prompt = GetImageGenText(),
                image = Base64ToUint8Array(GetNewImage()),
            }, outputType: "buffereventstream", maxTokens: 100));

            // Rejects stream ("8001: Invalid input"), so it stays a single JSON answer.
            map.Add("@cf/meta/llama-guard-3-8b", "Safety-classifies one ~20-word user message.", m => Raw(m, new MessagePrompt
            {
                Messages = [new Message { Role = "user", Content = GetText() }],
            }, maxTokens: 100));

            // Responses API: max_tokens is ignored, so without max_output_tokens the answer is unbounded
            // and runs past the 40 s request timeout.
            foreach (var name in new[] { "@cf/openai/gpt-oss-120b", "@cf/openai/gpt-oss-20b" })
            {
                map.Add(name, "One Responses API request, capped at 100 output tokens; latency is the full answer.", m => Raw(m, new ResponseAPIPrompt
                {
                    input = [new Message { Role = "user", Content = GetText() }],
                    modelName = m,
                    MaxOutputTokens = 100,
                }));
            }

            // CLEF: an evaluator that answers typed questions about a "state". It rejects max_tokens.
            foreach (var (name, selector) in new[] { ("@cf/cloudflare/clef", "clef"), ("@cf/cloudflare/clef-flash", "clef-flash"), ("@cf/cloudflare/clef-omni", "clef-omni") })
            {
                map.Add(name, ClefDescription, m => Raw(m, new
                {
                    model = selector,
                    state = GetText(),
                    questions = new Dictionary<string, object>
                    {
                        ["computers"] = new { type = "noul", instructions = "Is this text about computers?" },
                    },
                }));
            }

            // Clairic (CLEF's sibling): extracts typed values from a "state", with confidences. Also
            // rejects max_tokens. One datetime field: the answer is the run's own timestamp.
            map.Add("@cf/cloudflare/clairic", "Extracts one typed value (a timestamp) from a ~20-word paragraph.", m => Raw(m, new
            {
                model = "clairic",
                state = GetText(),
                fields = new Dictionary<string, object>
                {
                    ["time"] = new { type = "datetime", instructions = "The current time stated in the text." },
                },
            }));

            // Speech

            map.Add("@cf/myshell-ai/melotts", "Speaks a ~20-word paragraph; checks audio came back.", m => new AIJobConfig
            {
                ModelName = m,
                Input = "text",
                InputField = "prompt",
                OutputType = "JsonCheckFieldStr",
                OutputTypeCheck = "audio",
                ContentStr = GetText(),
            });

            map.Add("@cf/openai/whisper-large-v3-turbo", TranscribeDescription, m => new AIJobConfig
            {
                ModelName = m,
                Input = "text",
                InputField = "audio",
                OutputType = "json",
                ContentStr = GetAudioBase64(),
            });

            // Turn detection ("Dumb Pipe" task): base64 audio in, {is_complete, probability} out.
            map.Add("@cf/pipecat-ai/smart-turn-v2", "Detects end of turn in a 2-second speech clip.", m => Raw(m, new { audio = GetAudioBase64() }));

            // Images in

            map.Add("@cf/microsoft/resnet-50", "Classifies a 480x502 photo.", m => Uint8Array(m, "image", GetNewImage()));
            map.Add("@cf/llava-hf/llava-1.5-7b-hf", "Describes a 480x502 photo, capped at 100 tokens.", m =>
            {
                var config = Uint8Array(m, "image", GetNewImage());
                config.MaxTokens = 100;
                return config;
            });

            // Always answers as an event stream, even when not asked to stream.
            map.Add("@cf/moondream/moondream3.1-9B-A2B", "Answers one question about a 480x502 photo.", m => Raw(m, new
            {
                task = "query",
                image = GetImageDataUri(),
                question = "What's in this image?",
            }, outputType: "stream"));

            // Text in, label/score out

            map.Add("@cf/huggingface/distilbert-sst-2-int8", "Sentiment of one ~20-word paragraph.", m => Text(m, "text", GetText()));

            map.Add("@cf/baai/bge-reranker-base", "Scores 2 passages against one query.", m => Raw(m, new
            {
                query = "How do computers work?",
                contexts = new[] { new { text = GetText() }, new { text = "Bananas are a good source of potassium." } },
            }));

            map.Add("@cf/baai/bge-m3", EmbedDescription, m => Raw(m, new
            {
                contexts = new[] { new { text = GetText() } },
            }));

            // Translation

            map.Add("@cf/meta/m2m100-1.2b", "Translates a ~20-word paragraph, English to Spanish.", m => Raw(m, new
            {
                text = GetText(),
                source_lang = "english",
                target_lang = "spanish",
            }));

            map.Add("@cf/ai4bharat/indictrans2-en-indic-1B", "Translates a ~20-word paragraph, English to Hindi.", m => Raw(m, new
            {
                text = GetText(),
                target_language = "hin_Deva",
            }));

            // Text-to-image. Steps are pinned at each model's default so a silent default change can't
            // move the series. These return a binary PNG stream, which "json" would report as {} without
            // reading it; "stream" reads it and fails an empty image.

            foreach (var name in new[] { "@cf/lykon/dreamshaper-8-lcm", "@cf/bytedance/stable-diffusion-xl-lightning", "@cf/stabilityai/stable-diffusion-xl-base-1.0" })
                map.Add(name, ImageDescription, m => Raw(m, new { prompt = GetText(), num_steps = 20 }, outputType: "stream"));

            map.Add("@cf/runwayml/stable-diffusion-v1-5-inpainting", "Inpaints a 480x502 photo at 20 steps; reads the whole PNG.", m => Raw(m, new
            {
                prompt = GetImageGenText(),
                image = Base64ToUint8Array(GetNewImage()),
                mask = Base64ToUint8Array(GetNewImage()),
                num_steps = 20,
            }, outputType: "stream"));

            // Rejects max_tokens ("Additional or unevaluated properties").
            map.Add("@cf/black-forest-labs/flux-1-schnell", "Generates one image at 4 steps; checks an image came back.", m =>
            {
                var config = Raw(m, new { prompt = GetText(), steps = 4 }, outputType: "JsonCheckFieldStr");
                config.OutputTypeCheck = "image";
                return config;
            });

            // Same request shape per task

            // Speech recognition: the raw WAV bytes as a uint8 array.
            foreach (var name in new[] { "@cf/openai/whisper", "@cf/openai/whisper-tiny-en" })
                map.Add(name, TranscribeDescription, m => Uint8Array(m, "audio", GetNewAudio()));

            foreach (var name in new[]
                     {
                         "@cf/baai/bge-base-en-v1.5", "@cf/baai/bge-large-en-v1.5", "@cf/baai/bge-small-en-v1.5",
                         "@cf/google/embeddinggemma-300m", "@cf/pfnet/plamo-embedding-1b", "@cf/qwen/qwen3-embedding-0.6b",
                     })
                map.Add(name, EmbedDescription, m => Text(m, "text", GetText()));

            // Chat models: system + user messages, streamed, 100 output tokens.
            foreach (var name in new[]
                     {
                         "@cf/aisingapore/gemma-sea-lion-v4-27b-it",
                         "@cf/daily-co/phonellm-mini-alpha-2",
                         "@cf/deepseek-ai/deepseek-r1-distill-qwen-32b",
                         "@cf/deepseek-ai/deepseek-v4-flash-0731",
                         "@cf/deepseek-ai/deepseek-v4-pro-0813",
                         "@cf/google/gemma-2b-it-lora",
                         "@cf/google/gemma-4-26b-a4b-it",
                         "@cf/google/gemma-7b-it-lora",
                         "@cf/ibm-granite/granite-4.0-h-micro",
                         "@cf/meta-llama/llama-2-7b-chat-hf-lora",
                         "@cf/meta/llama-3.1-70b-instruct",
                         "@cf/meta/llama-3.1-8b-instruct-fast",
                         "@cf/meta/llama-3.1-8b-instruct-fp8",
                         "@cf/meta/llama-3.2-1b-instruct",
                         "@cf/meta/llama-3.2-3b-instruct",
                         "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
                         "@cf/meta/llama-4-scout-17b-16e-instruct",
                         "@cf/mistral/mistral-7b-instruct-v0.2-lora",
                         "@cf/mistralai/mistral-small-3.1-24b-instruct",
                         "@cf/moonshotai/kimi-k2.6",
                         "@cf/moonshotai/kimi-k2.7-code",
                         "@cf/nvidia/nemotron-3-120b-a12b",
                         "@cf/qwen/qwen2.5-coder-32b-instruct",
                         "@cf/qwen/qwen3-30b-a3b-fp8",
                         "@cf/qwen/qwen3.8-27b",
                         "@cf/qwen/qwq-32b",
                         "@cf/zai-org/glm-4.7-flash",
                         "@cf/zai-org/glm-5.2",
                         "@cf/zai-org/glm-5.3",
                         "@cf/zai-org/glm-5.3-flash",
                     })
                map.Add(name, ChatDescription, ChatStream);

            return map.Builders;
        }

        /// <summary>A name -> builder map that also records the order models were added in and their descriptions.</summary>
        private sealed class OrderedRegistry
        {
            private readonly List<string> _order;
            private readonly Dictionary<string, string> _descriptions;
            public Dictionary<string, Func<string, AIJobConfig>> Builders { get; } = new(StringComparer.OrdinalIgnoreCase);

            public OrderedRegistry(List<string> order, Dictionary<string, string> descriptions)
            {
                _order = order;
                _descriptions = descriptions;
            }

            public void Add(string name, string description, Func<string, AIJobConfig> build)
            {
                if (!Builders.TryAdd(name, m =>
                    {
                        var config = build(m);
                        config.Description = description;
                        return config;
                    }))
                    throw new InvalidOperationException($"AI model {name} is listed twice");
                _order.Add(name);
                _descriptions[name] = description;
            }
        }

        /// <summary>The default for chat models: system + user messages, streamed, 100 output tokens.</summary>
        private AIJobConfig ChatStream(string model) => new AIJobConfig
        {
            ModelName = model,
            Input = "raw",
            InputField = "n/a",
            OutputType = "buffereventstream",
            MaxTokens = 100,
            ContentStr = JsonSerializer.Serialize(new MessagePrompt
            {
                Messages =
                [
                    new Message { Role = "system", Content = "you are a computer science assistant who likes to ramble" },
                    new Message { Role = "user", Content = GetText() },
                ],
            }),
        };

        /// <summary>A JSON body. max_tokens is only sent when given: some models reject unknown properties.</summary>
        private static AIJobConfig Raw(string model, object body, string outputType = "json", int? maxTokens = null) => new AIJobConfig
        {
            ModelName = model,
            Input = "raw",
            InputField = "n/a",
            OutputType = outputType,
            ContentStr = JsonSerializer.Serialize(body),
            MaxTokens = maxTokens,
        };

        private static AIJobConfig Text(string model, string field, string text) => new AIJobConfig
        {
            ModelName = model,
            Input = "text",
            InputField = field,
            OutputType = "json",
            ContentStr = text,
        };

        private static AIJobConfig Uint8Array(string model, string field, byte[] content) => new AIJobConfig
        {
            ModelName = model,
            Input = "uint8array",
            InputField = field,
            OutputType = "json",
            Content = content,
        };

        /// <summary>The Worker turns a raw-JSON string with this prefix into a Uint8Array.</summary>
        private static string Base64ToUint8Array(byte[] bytes) => $"$base64touint8array:{Convert.ToBase64String(bytes)}";

        public partial class ResponseAPIPrompt
        {
            [JsonPropertyName("input")]
            public Message[] input { get; set; }

            [JsonPropertyName("model")]
            public string modelName { get; set; }

            [JsonPropertyName("max_output_tokens")]
            public int? MaxOutputTokens { get; set; }
        }

        public partial class MessagePrompt
        {
            [JsonPropertyName("messages")]
            public Message[] Messages { get; set; }
        }

        public partial class Message
        {
            [JsonPropertyName("role")]
            public string Role { get; set; }

            [JsonPropertyName("content")]
            public string Content { get; set; }
        }

        public string GetImageGenText()
        {
            return $"Please generate an image with the current timestamp: {DateTime.UtcNow.ToString("G")}";
        }
        public string GetText()
        {
            return $"The current time is {DateTime.UtcNow.ToString("G")}. Please explain in much detail how computers work, or at least a paragraph overview." ;
        }

        public string GetImageDataUri() => $"data:image/jpeg;base64,{Convert.ToBase64String(GetNewImage())}";

        public string GetAudioBase64() => Convert.ToBase64String(GetNewAudio());

        public byte[] GetNewImage()
        {
            using var inputImage = SKBitmap.Decode(_sampleImage); // Load the image

            Random rand = new Random();

            //Iterate over the pixels
            for (int y = 0; y < inputImage.Height; y++)
            {
                for (int x = 0; x < inputImage.Width; x++)
                {
                    // Get the current pixel color
                    var oldColor = inputImage.GetPixel(x, y);

                    // Create noise
                    var noise = new SKColor((byte)rand.Next(256),
                        (byte)rand.Next(256),
                        (byte)rand.Next(256));

                    // Add noise to the old color (with a 5% factor to not distort the image too much)
                    var newColor = new SKColor((byte)(oldColor.Red * 0.95f + noise.Red * 0.05f),
                        (byte)(oldColor.Green * 0.95f + noise.Green * 0.05f),
                        (byte)(oldColor.Blue * 0.95f + noise.Blue * 0.05f));

                    // Set new pixel color to the image
                    inputImage.SetPixel(x, y, newColor);
                }
            }

            using var data = inputImage.Encode(SKEncodedImageFormat.Jpeg, 80);
            return data.ToArray();
        }

        public byte[] GetNewAudio()
        {
            using (WaveStream stream = new RawSourceWaveStream(new MemoryStream(_sampleAudio), new WaveFormat()))
            using (WaveFileReader reader = new WaveFileReader(stream))
            {
                int byteDepth = reader.WaveFormat.BitsPerSample / 8;
                var buffer = new byte[reader.Length];
                int read = reader.Read(buffer, 0, buffer.Length);
                var rnd = new Random();

                for (int i = 0; i < read; i += byteDepth)
                {
                    short amplitude = BitConverter.ToInt16(buffer, i);
                    short noise = (short)rnd.Next(-1, 2);
                    short withNoise = (short)(amplitude + short.MaxValue * 0.01 * noise);

                    byte[] withNoiseBytes = BitConverter.GetBytes(withNoise);

                    // Write the noise-added data back into the buffer
                    for (int b = 0; b < byteDepth; b++)
                    {
                        if ((i + b) < buffer.Length)
                        {
                            buffer[i + b] = withNoiseBytes[b];
                        }
                    }
                }

                using (var ms = new MemoryStream())
                using (WaveFileWriter writer = new WaveFileWriter(ms, reader.WaveFormat))
                {
                    writer.Write(buffer, 0, read);
                    return ms.ToArray();
                }
            }
        }
    }

    public class AIJobConfig
    {
        public string? ContentStr
        {
            set => Content = Encoding.UTF8.GetBytes(value);
        }

        public byte[]? Content { get; set; }

        public string ModelName { get; set; }

        public string Input { get; set; }

        public string InputField { get; set; }

        public string OutputType { get; set; }

        public string OutputTypeCheck { get; set; }

        /// <summary>Sent as max_tokens; only text generators set it.</summary>
        public int? MaxTokens { get; set; }

        /// <summary>One short line on how the model is tested, stored as the job's description.</summary>
        public string Description { get; set; }


    }


}
