using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using UnityEngine;
using UnityEngine.Rendering;

namespace Echo.FreePrototype
{
    /// <summary>
    /// Standalone runtime test harness and capture runner.
    ///
    /// Provides batchmode execution and automated verification inside standalone
    /// player builds without requiring the Unity Editor:
    /// 1. <c>-echoCaptureMatrix &lt;fast|hero|all|full&gt; -echoCaptureRoot &lt;dir&gt;</c>:
    ///    Runs procedural capture takes using <see cref="EchoInteractionLab"/>,
    ///    records metrics via <see cref="EchoInteractionMetricsRecorder"/>,
    ///    saves PNG frames, and writes <c>metrics.json</c> for
    ///    <c>tools/capture/encode_interaction_capture.py</c>.
    /// 2. <c>-echoVerifyAll &lt;outputDir&gt;</c>:
    ///    Runs automated playthroughs across Bedroom, Harbor Street, and Saffron Café,
    ///    testing all 18 interactions and choice branches, capturing hold screenshots,
    ///    verifying all 10 acceptance gates, and emitting <c>verification_report.json</c>.
    /// </summary>
    [DisallowMultipleComponent]
    public sealed class EchoRuntimeVerification : MonoBehaviour
    {
        private const string MatrixArgument = "-echoCaptureMatrix";
        private const string RootArgument = "-echoCaptureRoot";
        private const string VerifyArgument = "-echoVerifyAll";

        private const int CaptureWidth = 1280;
        private const int CaptureHeight = 720;
        private const int DeterministicSeed = 20260101;
        private const int MaxFramesPerTake = 5000;

        private const string CaptureCharacterId = "YBot";
        private const int FastFrameRate = 60;
        private const int FastCameraPitchDegrees = 10;
        private static readonly int[] FastCameraYawsDegrees = { 315, 0, 45 };

        public static bool InitializeHarness()
        {
            string matrix = ReadArgument(MatrixArgument, string.Empty);
            string captureRoot = ReadArgument(RootArgument, string.Empty);
            string verifyRoot = ReadArgument(VerifyArgument, string.Empty);

            if (string.IsNullOrEmpty(matrix) && string.IsNullOrEmpty(verifyRoot))
            {
                return false;
            }

            Debug.Log($"[Echo Harness] Initializing with matrix='{matrix}', captureRoot='{captureRoot}', verifyRoot='{verifyRoot}'");
            GameObject harnessHost = new("[EchoRuntimeVerification]");
            DontDestroyOnLoad(harnessHost);
            EchoRuntimeVerification runner = harnessHost.AddComponent<EchoRuntimeVerification>();

            if (!string.IsNullOrEmpty(verifyRoot) && string.IsNullOrEmpty(matrix))
            {
                if (GameObject.Find(EchoWorldBootstrap.PrototypeName) == null)
                {
                    GameObject host = new(EchoWorldBootstrap.PrototypeName);
                    host.AddComponent<EchoWorldBootstrap>();
                }
            }

            runner.StartCoroutine(runner.Execute(matrix, captureRoot, verifyRoot));
            return true;
        }

        private IEnumerator Execute(string matrix, string captureRoot, string verifyRoot)
        {
            yield return null; // Wait for initial scene load and Awake/Start cycles to settle

            bool anyFailure = false;

            if (!string.IsNullOrEmpty(matrix))
            {
                if (string.IsNullOrEmpty(captureRoot))
                {
                    captureRoot = Path.Combine(Application.dataPath, "..", "Captures", matrix);
                }

                Debug.Log($"[Echo Harness] Running capture matrix '{matrix}' into '{captureRoot}'");
                bool matrixSuccess = RunCaptureMatrix(matrix, captureRoot);
                if (!matrixSuccess)
                {
                    anyFailure = true;
                }
            }

            if (!string.IsNullOrEmpty(verifyRoot))
            {
                Debug.Log($"[Echo Harness] Running verify-all test suite into '{verifyRoot}'");
                bool verifySuccess = false;
                yield return StartCoroutine(RunVerifyAllRoutine(verifyRoot, result => verifySuccess = result));
                if (!verifySuccess)
                {
                    anyFailure = true;
                }
            }

            Debug.Log($"[Echo Harness] Execution finished. Overall status: {(anyFailure ? "FAILED" : "PASSED")}");
            Application.Quit(anyFailure ? 1 : 0);
            System.Diagnostics.Process.GetCurrentProcess().Kill();
        }

        #region Matrix Capture

        private bool RunCaptureMatrix(string matrix, string root)
        {
            // Disable or destroy the default world prototype during isolated lab captures
            GameObject prototype = GameObject.Find("EchoFreePrototype");
            if (prototype != null)
            {
                prototype.SetActive(false);
            }

            string takesRoot = Path.Combine(root, "takes");
            Directory.CreateDirectory(takesRoot);

            List<RuntimeTake> takes = BuildTakes(matrix.ToLowerInvariant());
            if (takes.Count == 0)
            {
                Debug.LogError($"[Echo Harness] Matrix '{matrix}' produced no takes.");
                return false;
            }

            RenderTexture target = null;
            Texture2D readback = null;

            if (SystemInfo.graphicsDeviceType != GraphicsDeviceType.Null)
            {
                target = new RenderTexture(CaptureWidth, CaptureHeight, 24, RenderTextureFormat.ARGB32)
                {
                    name = "EchoHarnessCaptureTarget",
                    antiAliasing = 1
                };
            }
            readback = new Texture2D(CaptureWidth, CaptureHeight, TextureFormat.RGB24, false);

            float originalFixedDelta = Time.fixedDeltaTime;
            float originalMaxDelta = Time.maximumDeltaTime;

            int completedTakes = 0;
            int failedTakes = 0;

            try
            {
                for (int i = 0; i < takes.Count; i++)
                {
                    RuntimeTake take = takes[i];
                    bool takeSuccess = RunSingleTake(take, takesRoot, target, readback);
                    if (takeSuccess)
                    {
                        completedTakes++;
                    }
                    else
                    {
                        failedTakes++;
                    }
                }
            }
            finally
            {
                Time.fixedDeltaTime = originalFixedDelta;
                Time.maximumDeltaTime = originalMaxDelta;

                if (target != null)
                {
                    DestroyImmediate(target);
                }
                if (readback != null)
                {
                    DestroyImmediate(readback);
                }
            }

            Debug.Log($"[Echo Harness] Matrix completed: {completedTakes} passed, {failedTakes} failed.");
            return failedTakes == 0;
        }

        private bool RunSingleTake(
            RuntimeTake take,
            string takesRoot,
            RenderTexture target,
            Texture2D readback)
        {
            string takeId = take.TakeId;
            string takeDirectory = Path.Combine(takesRoot, takeId);
            Directory.CreateDirectory(takeDirectory);

            float frameDeltaSeconds = 1f / take.FrameRate;
            Time.captureDeltaTime = frameDeltaSeconds;
            Time.fixedDeltaTime = frameDeltaSeconds;
            Time.maximumDeltaTime = frameDeltaSeconds;
            UnityEngine.Random.InitState(DeterministicSeed);

            EchoInteractionLab lab = null;
            EchoInteractionMetricsRecorder recorder = null;
            GameObject recorderHost = null;

            try
            {
                lab = EchoInteractionLab.Build(CaptureCharacterId, take.InteractionId);
                if (lab == null || !lab.IsReady)
                {
                    Debug.LogError($"[Echo Harness] Take '{takeId}': lab failed to build or is not ready.");
                    return false;
                }

                if (!lab.SetApproachYawDegrees(take.ApproachYawDegrees))
                {
                    Debug.LogError($"[Echo Harness] Take '{takeId}': could not set approach yaw {take.ApproachYawDegrees}.");
                    return false;
                }

                lab.SetCameraPose(take.CameraYawDegrees, take.CameraPitchDegrees, take.CameraDistanceMeters);

                recorderHost = new GameObject("EchoHarnessMetricsRecorder");
                recorder = recorderHost.AddComponent<EchoInteractionMetricsRecorder>();
                recorder.BeginTake(lab.Coordinator, lab.Prop, lab.Rig, takeId, frameDeltaSeconds);

                if (!recorder.IsRecording)
                {
                    Debug.LogError($"[Echo Harness] Take '{takeId}': recorder refused to begin.");
                    return false;
                }

                if (!lab.BeginInteraction())
                {
                    Debug.LogError($"[Echo Harness] Take '{takeId}': lab refused to begin interaction.");
                    return false;
                }

                int frameIndex = 0;
                while (lab.IsInteractionRunning && frameIndex < MaxFramesPerTake)
                {
                    lab.Tick(frameDeltaSeconds);
                    WriteFrame(lab.Camera, target, readback, takeDirectory, frameIndex);
                    frameIndex++;
                }

                recorder.EndTake();

                if (frameIndex == 0 || recorder.FrameCount == 0)
                {
                    Debug.LogError($"[Echo Harness] Take '{takeId}': 0 frames rendered or rig never evaluated.");
                    return false;
                }

                string metricsJson = recorder.ToJson();
                File.WriteAllText(Path.Combine(takeDirectory, "metrics.json"), metricsJson, new UTF8Encoding(false));

                Debug.Log($"[Echo Harness] Take '{takeId}' rendered {frameIndex} frames, {recorder.FrameCount} samples. GripErr: {recorder.GripPositionErrorMeters:F4}m, FootErr: {recorder.FootErrorMeters:F4}m, RestoreErr: {recorder.SupportRestoreErrorMeters:F4}m");
                return true;
            }
            catch (Exception ex)
            {
                Debug.LogError($"[Echo Harness] Exception during take '{takeId}': {ex}");
                return false;
            }
            finally
            {
                if (recorder != null)
                {
                    recorder.EndTake();
                }
                if (recorderHost != null)
                {
                    DestroyImmediate(recorderHost);
                }
                if (lab != null && lab.gameObject != null)
                {
                    DestroyImmediate(lab.gameObject);
                }
            }
        }

        private static List<RuntimeTake> BuildTakes(string matrix)
        {
            List<RuntimeTake> takes = new();

            if (matrix == "fast")
            {
                EchoInteractionProfile profile = EchoInteractionProfileCatalog.Find("photograph");
                if (profile != null)
                {
                    float frontApproach = profile.approachYawDegrees != null && profile.approachYawDegrees.Length > 0
                        ? profile.approachYawDegrees[0]
                        : 0f;
                    foreach (int yaw in FastCameraYawsDegrees)
                    {
                        takes.Add(new RuntimeTake(profile.interactionId, frontApproach, yaw, FastCameraPitchDegrees, 1.6f, "mid", FastFrameRate));
                    }
                }
                return takes;
            }

            if (matrix == "hero")
            {
                string[] heroIds = { "photograph", "phone", "mug", "suitcase", "sketchbook", "tip_jar" };
                foreach (string id in heroIds)
                {
                    EchoInteractionProfile profile = EchoInteractionProfileCatalog.Find(id);
                    if (profile != null)
                    {
                        float frontApproach = profile.approachYawDegrees != null && profile.approachYawDegrees.Length > 0
                            ? profile.approachYawDegrees[0]
                            : 0f;
                        takes.Add(new RuntimeTake(profile.interactionId, frontApproach, 0, FastCameraPitchDegrees, 1.6f, "mid", FastFrameRate));
                    }
                }
                return takes;
            }

            if (matrix == "all" || matrix == "full")
            {
                string[] heroIds = { "photograph", "phone", "mug", "suitcase", "sketchbook", "tip_jar" };
                foreach (string id in heroIds)
                {
                    EchoInteractionProfile profile = EchoInteractionProfileCatalog.Find(id);
                    if (profile != null)
                    {
                        float frontApproach = profile.approachYawDegrees != null && profile.approachYawDegrees.Length > 0
                            ? profile.approachYawDegrees[0]
                            : 0f;
                        foreach (int yaw in FastCameraYawsDegrees)
                        {
                            takes.Add(new RuntimeTake(profile.interactionId, frontApproach, yaw, FastCameraPitchDegrees, 1.6f, "mid", FastFrameRate));
                        }
                    }
                }
                return takes;
            }

            return takes;
        }

        private static void WriteFrame(
            Camera camera,
            RenderTexture target,
            Texture2D readback,
            string takeDirectory,
            int frameIndex)
        {
            if (camera != null && target != null && SystemInfo.graphicsDeviceType != GraphicsDeviceType.Null)
            {
                RenderInto(camera, target);
                RenderTexture previousActive = RenderTexture.active;
                try
                {
                    RenderTexture.active = target;
                    readback.ReadPixels(new Rect(0f, 0f, target.width, target.height), 0, 0, false);
                    readback.Apply(false);
                }
                finally
                {
                    RenderTexture.active = previousActive;
                }
            }

            string index = frameIndex.ToString("00000", CultureInfo.InvariantCulture);
            string fileName = $"frame_{index}.png";
            File.WriteAllBytes(Path.Combine(takeDirectory, fileName), readback.EncodeToPNG());
        }

        private static void RenderInto(Camera camera, RenderTexture target)
        {
            RenderPipeline.StandardRequest request = new() { destination = target };
            if (RenderPipeline.SupportsRenderRequest(camera, request))
            {
                RenderPipeline.SubmitRenderRequest(camera, request);
                return;
            }

            RenderTexture previousTarget = camera.targetTexture;
            try
            {
                camera.targetTexture = target;
                camera.Render();
            }
            finally
            {
                camera.targetTexture = previousTarget;
            }
        }

        #endregion

        #region End-to-End Verification

        [Serializable]
        public sealed class VerificationReport
        {
            public string timestamp;
            public int totalTests;
            public int passedTests;
            public int failedTests;
            public List<SceneVerificationResult> scenes = new();
        }

        [Serializable]
        public sealed class SceneVerificationResult
        {
            public string sceneId;
            public bool passed;
            public List<InteractionVerificationResult> interactions = new();
        }

        [Serializable]
        public sealed class InteractionVerificationResult
        {
            public string interactionId;
            public bool isHeroProp;
            public bool passed;
            public string observation;
            public float gripPositionErrorMeters;
            public float gripAngleErrorDegrees;
            public float footErrorMeters;
            public float propPenetrationMeters;
            public float supportRestoreErrorMeters;
            public float maxPropSpeedMetersPerSecond;
            public float propMovementBeforeContactMeters;
            public int attachFrame;
            public int releaseFrame;
            public bool bothFeetGrounded;
            public List<string> failureReasons = new();
            public string holdScreenshot;
            public string restowedScreenshot;
        }

        private IEnumerator RunVerifyAllRoutine(string outputRoot, Action<bool> callback)
        {
            Directory.CreateDirectory(outputRoot);
            string screenshotsDir = Path.Combine(outputRoot, "screenshots");
            Directory.CreateDirectory(screenshotsDir);

            EchoWorldBootstrap bootstrap = FindAnyObjectByType<EchoWorldBootstrap>();
            if (bootstrap == null)
            {
                Debug.LogError("[Echo Verify] EchoWorldBootstrap not found in scene!");
                callback(false);
                yield break;
            }

            VerificationReport report = new()
            {
                timestamp = DateTime.UtcNow.ToString("o", CultureInfo.InvariantCulture)
            };

            RenderTexture screenshotTarget = null;
            Texture2D screenshotReadback = new(CaptureWidth, CaptureHeight, TextureFormat.RGB24, false);
            if (SystemInfo.graphicsDeviceType != GraphicsDeviceType.Null)
            {
                screenshotTarget = new RenderTexture(CaptureWidth, CaptureHeight, 24, RenderTextureFormat.ARGB32);
            }

            // 1. Verify Bedroom (4 hero props, 2 observables, 1 choice)
            SceneVerificationResult bedroomResult = new() { sceneId = "bedroom" };
            bootstrap.ShowBedroom();
            yield return null;
            yield return null;

            yield return StartCoroutine(VerifyBedroomScene(bootstrap, screenshotsDir, screenshotTarget, screenshotReadback, bedroomResult));
            report.scenes.Add(bedroomResult);

            // 2. Verify Harbor Street (6 observables/actions, 1 choice)
            SceneVerificationResult streetResult = new() { sceneId = "harbor-street" };
            bootstrap.ShowHarborStreet();
            yield return null;
            yield return null;

            yield return StartCoroutine(VerifyStreetScene(bootstrap, screenshotsDir, screenshotTarget, screenshotReadback, streetResult));
            report.scenes.Add(streetResult);

            // 3. Verify Saffron Cafe (2 hero props, 4 observables/actions, 1 choice)
            SceneVerificationResult cafeResult = new() { sceneId = "cafe-shop" };
            bootstrap.ShowCafeShop();
            yield return null;
            yield return null;

            yield return StartCoroutine(VerifyCafeScene(bootstrap, screenshotsDir, screenshotTarget, screenshotReadback, cafeResult));
            report.scenes.Add(cafeResult);

            // Aggregate report
            int total = 0;
            int passed = 0;
            int failed = 0;
            foreach (var s in report.scenes)
            {
                foreach (var i in s.interactions)
                {
                    total++;
                    if (i.passed) passed++;
                    else failed++;
                }
            }
            report.totalTests = total;
            report.passedTests = passed;
            report.failedTests = failed;

            string json = JsonUtility.ToJson(report, true);
            string reportPath = Path.Combine(outputRoot, "verification_report.json");
            File.WriteAllText(reportPath, json, new UTF8Encoding(false));

            Debug.Log($"[Echo Verify] Report written to: {reportPath}");
            Debug.Log($"[Echo Verify] Total tests: {total}, Passed: {passed}, Failed: {failed}");

            if (screenshotTarget != null) DestroyImmediate(screenshotTarget);
            if (screenshotReadback != null) DestroyImmediate(screenshotReadback);

            callback(failed == 0);
        }

        private IEnumerator VerifyBedroomScene(
            EchoWorldBootstrap bootstrap,
            string screenshotsDir,
            RenderTexture target,
            Texture2D readback,
            SceneVerificationResult result)
        {
            EchoBedroomVignette vignette = bootstrap.BedroomVignette;
            EchoInteractionCoordinator coordinator = bootstrap.BedroomCoordinator;

            string[] heroProps = { "photograph", "phone", "mug", "suitcase" };
            foreach (string propId in heroProps)
            {
                InteractionVerificationResult r = new()
                {
                    interactionId = propId,
                    isHeroProp = true
                };

                EchoHeroProp heroProp = null;
                EchoInteractionStation station = null;
                if (coordinator != null && coordinator.IsRegistered(propId))
                {
                    coordinator.TryGetRegistration(propId, out heroProp, out station);
                }

                if (coordinator == null || heroProp == null)
                {
                    r.passed = false;
                    r.failureReasons.Add($"Prop '{propId}' not registered on bedroom coordinator.");
                    result.interactions.Add(r);
                    continue;
                }

                // Attach recorder
                GameObject recHost = new($"Recorder_{propId}");
                EchoInteractionMetricsRecorder recorder = recHost.AddComponent<EchoInteractionMetricsRecorder>();
                recorder.BeginTake(coordinator, heroProp, coordinator.Rig, $"bedroom_{propId}", Time.fixedDeltaTime);

                // Teleport / align character to station
                if (station != null && station.TryResolveStandPose(bootstrap.BedroomController.transform.position, out Vector3 standPos, out Quaternion standRot))
                {
                    bootstrap.BedroomController.transform.SetPositionAndRotation(standPos, standRot);
                    Physics.SyncTransforms();
                }

                vignette.InteractForTest(propId);

                // Wait until reaching hold
                float timeout = 8f;
                float elapsed = 0f;
                bool reachedHold = false;
                string holdShot = Path.Combine(screenshotsDir, $"bedroom_{propId}_hold.png");

                while (coordinator.IsBusy && elapsed < timeout)
                {
                    if (!reachedHold && coordinator.State == EchoInteractionState.Hold)
                    {
                        reachedHold = true;
                        TakeScreenshot(bootstrap.MainCamera, target, readback, holdShot);
                        r.holdScreenshot = holdShot;
                    }
                    yield return null;
                    elapsed += Time.deltaTime;
                }

                recorder.EndTake();
                DestroyImmediate(recHost);

                string restowedShot = Path.Combine(screenshotsDir, $"bedroom_{propId}_restowed.png");
                TakeScreenshot(bootstrap.MainCamera, target, readback, restowedShot);
                r.restowedScreenshot = restowedShot;

                // Check metrics
                EvaluateMetrics(recorder, r);
                r.observation = vignette.CurrentObservation;

                if (r.failureReasons.Count == 0)
                {
                    r.passed = true;
                    Debug.Log($"[Echo Verify] Bedroom prop '{propId}' PASSED 10/10 gates!");
                }
                else
                {
                    r.passed = false;
                    Debug.LogError($"[Echo Verify] Bedroom prop '{propId}' FAILED gates: {string.Join(", ", r.failureReasons)}");
                }

                result.interactions.Add(r);
                yield return null;
            }

            // Verify Bedroom Observables: bed, window
            string[] observables = { "bed", "window" };
            foreach (string obsId in observables)
            {
                InteractionVerificationResult r = new()
                {
                    interactionId = obsId,
                    isHeroProp = false
                };

                vignette.InteractForTest(obsId);
                yield return new WaitForSeconds(0.2f);

                string obsShot = Path.Combine(screenshotsDir, $"bedroom_{obsId}.png");
                TakeScreenshot(bootstrap.MainCamera, target, readback, obsShot);
                r.holdScreenshot = obsShot;
                r.observation = vignette.CurrentObservation;

                if (!string.IsNullOrEmpty(r.observation))
                {
                    r.passed = true;
                    Debug.Log($"[Echo Verify] Bedroom observable '{obsId}' PASSED: '{r.observation}'");
                }
                else
                {
                    r.passed = false;
                    r.failureReasons.Add($"Observable '{obsId}' yielded empty observation.");
                }
                result.interactions.Add(r);
            }

            // Verify Narrative Choice
            InteractionVerificationResult choiceRes = new()
            {
                interactionId = "choice_honest",
                isHeroProp = false
            };
            vignette.ChooseForTest(true);
            yield return new WaitForSeconds(0.2f);
            if (vignette.Stage == 3 && vignette.ChoiceMade)
            {
                choiceRes.passed = true;
                choiceRes.observation = vignette.CurrentObservation;
                Debug.Log("[Echo Verify] Bedroom honest choice PASSED!");
            }
            else
            {
                choiceRes.passed = false;
                choiceRes.failureReasons.Add($"Stage ({vignette.Stage}) or ChoiceMade ({vignette.ChoiceMade}) invalid.");
            }
            result.interactions.Add(choiceRes);

            result.passed = result.interactions.TrueForAll(i => i.passed);
        }

        private IEnumerator VerifyStreetScene(
            EchoWorldBootstrap bootstrap,
            string screenshotsDir,
            RenderTexture target,
            Texture2D readback,
            SceneVerificationResult result)
        {
            EchoPlayableVignette vignette = bootstrap.StreetVignette;

            string[] streetActions = { "route_map", "bus_bench", "bookshop", "crossing", "harbor", "visitor" };
            foreach (string actionId in streetActions)
            {
                InteractionVerificationResult r = new()
                {
                    interactionId = actionId,
                    isHeroProp = false
                };

                vignette.InteractForTest(actionId);
                yield return new WaitForSeconds(0.25f);

                string shot = Path.Combine(screenshotsDir, $"street_{actionId}.png");
                TakeScreenshot(bootstrap.MainCamera, target, readback, shot);
                r.holdScreenshot = shot;
                r.observation = vignette.CurrentObservation;

                if (!string.IsNullOrEmpty(r.observation))
                {
                    r.passed = true;
                    Debug.Log($"[Echo Verify] Harbor Street '{actionId}' PASSED: '{r.observation}'");
                }
                else
                {
                    r.passed = false;
                    r.failureReasons.Add($"Street action '{actionId}' produced empty observation.");
                }
                result.interactions.Add(r);
            }

            // Choice test
            InteractionVerificationResult choiceRes = new()
            {
                interactionId = "street_choice_honest",
                isHeroProp = false
            };
            vignette.ChooseForTest(true);
            yield return new WaitForSeconds(0.2f);
            if (vignette.Stage == 3 && vignette.ChoiceMade)
            {
                choiceRes.passed = true;
                choiceRes.observation = vignette.CurrentObservation;
                Debug.Log("[Echo Verify] Harbor Street choice PASSED!");
            }
            else
            {
                choiceRes.passed = false;
                choiceRes.failureReasons.Add("Street choice did not advance to stage 3.");
            }
            result.interactions.Add(choiceRes);

            result.passed = result.interactions.TrueForAll(i => i.passed);
        }

        private IEnumerator VerifyCafeScene(
            EchoWorldBootstrap bootstrap,
            string screenshotsDir,
            RenderTexture target,
            Texture2D readback,
            SceneVerificationResult result)
        {
            EchoPlayableVignette vignette = bootstrap.CafeVignette;
            EchoInteractionCoordinator coordinator = bootstrap.CafeCoordinator;

            string[] heroProps = { "sketchbook", "tip_jar" };
            foreach (string propId in heroProps)
            {
                InteractionVerificationResult r = new()
                {
                    interactionId = propId,
                    isHeroProp = true
                };

                EchoHeroProp heroProp = null;
                EchoInteractionStation station = null;
                if (coordinator != null && coordinator.IsRegistered(propId))
                {
                    coordinator.TryGetRegistration(propId, out heroProp, out station);
                }

                if (coordinator == null || heroProp == null)
                {
                    r.passed = false;
                    r.failureReasons.Add($"Prop '{propId}' not registered on cafe coordinator.");
                    result.interactions.Add(r);
                    continue;
                }

                GameObject recHost = new($"Recorder_{propId}");
                EchoInteractionMetricsRecorder recorder = recHost.AddComponent<EchoInteractionMetricsRecorder>();
                recorder.BeginTake(coordinator, heroProp, coordinator.Rig, $"cafe_{propId}", Time.fixedDeltaTime);

                if (station != null && station.TryResolveStandPose(bootstrap.CafeController.transform.position, out Vector3 standPos, out Quaternion standRot))
                {
                    bootstrap.CafeController.transform.SetPositionAndRotation(standPos, standRot);
                    Physics.SyncTransforms();
                }

                vignette.InteractForTest(propId);

                float timeout = 8f;
                float elapsed = 0f;
                bool reachedHold = false;
                string holdShot = Path.Combine(screenshotsDir, $"cafe_{propId}_hold.png");

                while (coordinator.IsBusy && elapsed < timeout)
                {
                    if (!reachedHold && coordinator.State == EchoInteractionState.Hold)
                    {
                        reachedHold = true;
                        TakeScreenshot(bootstrap.MainCamera, target, readback, holdShot);
                        r.holdScreenshot = holdShot;
                    }
                    yield return null;
                    elapsed += Time.deltaTime;
                }

                recorder.EndTake();
                DestroyImmediate(recHost);

                string restowedShot = Path.Combine(screenshotsDir, $"cafe_{propId}_restowed.png");
                TakeScreenshot(bootstrap.MainCamera, target, readback, restowedShot);
                r.restowedScreenshot = restowedShot;

                EvaluateMetrics(recorder, r);
                r.observation = vignette.CurrentObservation;

                if (r.failureReasons.Count == 0)
                {
                    r.passed = true;
                    Debug.Log($"[Echo Verify] Cafe prop '{propId}' PASSED 10/10 gates!");
                }
                else
                {
                    r.passed = false;
                    Debug.LogError($"[Echo Verify] Cafe prop '{propId}' FAILED gates: {string.Join(", ", r.failureReasons)}");
                }

                result.interactions.Add(r);
                yield return null;
            }

            // Cafe observables: door, pastries, last_table, rain_window
            string[] observables = { "door", "pastries", "last_table", "rain_window" };
            foreach (string obsId in observables)
            {
                InteractionVerificationResult r = new()
                {
                    interactionId = obsId,
                    isHeroProp = false
                };

                vignette.InteractForTest(obsId);
                yield return new WaitForSeconds(0.25f);

                string obsShot = Path.Combine(screenshotsDir, $"cafe_{obsId}.png");
                TakeScreenshot(bootstrap.MainCamera, target, readback, obsShot);
                r.holdScreenshot = obsShot;
                r.observation = vignette.CurrentObservation;

                if (!string.IsNullOrEmpty(r.observation))
                {
                    r.passed = true;
                    Debug.Log($"[Echo Verify] Cafe observable '{obsId}' PASSED: '{r.observation}'");
                }
                else
                {
                    r.passed = false;
                    r.failureReasons.Add($"Cafe observable '{obsId}' produced empty observation.");
                }
                result.interactions.Add(r);
            }

            // Choice test
            InteractionVerificationResult choiceRes = new()
            {
                interactionId = "cafe_choice_honest",
                isHeroProp = false
            };
            vignette.ChooseForTest(true);
            yield return new WaitForSeconds(0.2f);
            if (vignette.Stage == 3 && vignette.ChoiceMade)
            {
                choiceRes.passed = true;
                choiceRes.observation = vignette.CurrentObservation;
                Debug.Log("[Echo Verify] Saffron Cafe choice PASSED!");
            }
            else
            {
                choiceRes.passed = false;
                choiceRes.failureReasons.Add("Cafe choice did not advance to stage 3.");
            }
            result.interactions.Add(choiceRes);

            result.passed = result.interactions.TrueForAll(i => i.passed);
        }

        private static void EvaluateMetrics(EchoInteractionMetricsRecorder recorder, InteractionVerificationResult r)
        {
            r.gripPositionErrorMeters = recorder.GripPositionErrorMeters;
            r.gripAngleErrorDegrees = recorder.GripAngleErrorDegrees;
            r.footErrorMeters = recorder.FootErrorMeters;
            r.propPenetrationMeters = recorder.PropPenetrationMeters;
            r.supportRestoreErrorMeters = recorder.SupportRestoreErrorMeters;
            r.maxPropSpeedMetersPerSecond = recorder.MaxPropSpeedMetersPerSecond;
            r.propMovementBeforeContactMeters = recorder.PropMovementBeforeContactMeters;
            r.attachFrame = recorder.AttachFrame;
            r.releaseFrame = recorder.ReleaseFrame;
            r.bothFeetGrounded = recorder.BothFeetGrounded;

            if (r.gripPositionErrorMeters > 0.02f)
                r.failureReasons.Add($"gripPositionErrorMeters ({r.gripPositionErrorMeters:F4}m) > 0.02m");
            if (r.gripAngleErrorDegrees > 5.0f)
                r.failureReasons.Add($"gripAngleErrorDegrees ({r.gripAngleErrorDegrees:F2}°) > 5.0°");
            if (r.footErrorMeters > 0.02f)
                r.failureReasons.Add($"footErrorMeters ({r.footErrorMeters:F4}m) > 0.02m");
            if (r.propPenetrationMeters > 0.0f)
                r.failureReasons.Add($"propPenetrationMeters ({r.propPenetrationMeters:F4}m) > 0.0m");
            if (r.supportRestoreErrorMeters > 0.005f)
                r.failureReasons.Add($"supportRestoreErrorMeters ({r.supportRestoreErrorMeters:F4}m) > 0.005m");
            if (r.maxPropSpeedMetersPerSecond > 2.5f)
                r.failureReasons.Add($"maxPropSpeedMetersPerSecond ({r.maxPropSpeedMetersPerSecond:F2}m/s) > 2.5m/s");
            if (r.propMovementBeforeContactMeters > 0.001f)
                r.failureReasons.Add($"propMovementBeforeContactMeters ({r.propMovementBeforeContactMeters:F4}m) > 0.001m");
            if (r.attachFrame < 0)
                r.failureReasons.Add("prop never attached (attachFrame < 0)");
            if (r.releaseFrame < 0)
                r.failureReasons.Add("prop never released (releaseFrame < 0)");
            if (!r.bothFeetGrounded)
                r.failureReasons.Add("bothFeetGrounded is false");
        }

        private static void TakeScreenshot(Camera camera, RenderTexture target, Texture2D readback, string path)
        {
            if (camera != null && target != null && SystemInfo.graphicsDeviceType != GraphicsDeviceType.Null)
            {
                RenderInto(camera, target);
                RenderTexture previousActive = RenderTexture.active;
                try
                {
                    RenderTexture.active = target;
                    readback.ReadPixels(new Rect(0f, 0f, target.width, target.height), 0, 0, false);
                    readback.Apply(false);
                }
                finally
                {
                    RenderTexture.active = previousActive;
                }
            }
            File.WriteAllBytes(path, readback.EncodeToPNG());
        }

        #endregion

        #region Helpers

        private static string ReadArgument(string flag, string fallback)
        {
            string[] arguments = Environment.GetCommandLineArgs();
            for (int index = 0; index < arguments.Length - 1; index++)
            {
                if (string.Equals(arguments[index], flag, StringComparison.Ordinal))
                {
                    return arguments[index + 1];
                }
            }
            return fallback;
        }

        private readonly struct RuntimeTake
        {
            public readonly string InteractionId;
            public readonly float ApproachYawDegrees;
            public readonly int CameraYawDegrees;
            public readonly int CameraPitchDegrees;
            public readonly float CameraDistanceMeters;
            public readonly string ZoomLabel;
            public readonly int FrameRate;

            public RuntimeTake(
                string interactionId,
                float approachYawDegrees,
                int cameraYawDegrees,
                int cameraPitchDegrees,
                float cameraDistanceMeters,
                string zoomLabel,
                int frameRate)
            {
                InteractionId = interactionId;
                ApproachYawDegrees = approachYawDegrees;
                CameraYawDegrees = cameraYawDegrees;
                CameraPitchDegrees = cameraPitchDegrees;
                CameraDistanceMeters = cameraDistanceMeters;
                ZoomLabel = zoomLabel;
                FrameRate = frameRate;
            }

            public string TakeId
            {
                get
                {
                    int rounded = Mathf.RoundToInt(ApproachYawDegrees);
                    string approachTag = rounded == 0
                        ? "front"
                        : (rounded < 0 ? "left" : "right") + Mathf.Abs(rounded).ToString("000", CultureInfo.InvariantCulture);

                    return string.Concat(
                        InteractionId.ToLowerInvariant().Replace(' ', '_'),
                        "_",
                        approachTag,
                        "_yaw",
                        CameraYawDegrees.ToString("000", CultureInfo.InvariantCulture),
                        "_pitch",
                        CameraPitchDegrees.ToString("00", CultureInfo.InvariantCulture),
                        "_",
                        ZoomLabel,
                        "_",
                        FrameRate.ToString(CultureInfo.InvariantCulture),
                        "fps");
                }
            }
        }

        #endregion
    }
}
