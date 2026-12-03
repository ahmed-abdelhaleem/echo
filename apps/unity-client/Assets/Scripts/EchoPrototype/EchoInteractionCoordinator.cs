using System;
using System.Collections.Generic;
using UnityEngine;

namespace Echo.FreePrototype
{
    /// <summary>
    /// The ordered phases of a hero-prop interaction. The order in this enum is
    /// the order the coordinator walks, and nothing skips ahead: every phase is
    /// entered from the one above it and left for the one below it, with
    /// <see cref="Idle"/> closing the loop after <see cref="Recover"/>.
    /// </summary>
    public enum EchoInteractionState
    {
        /// <summary>Nothing is running; locomotion belongs to the player.</summary>
        Idle,

        /// <summary>Profile, prop, station, path and reachability are being checked.</summary>
        Validate,

        /// <summary>The prop and station are claimed and their rest poses recorded.</summary>
        Reserve,

        /// <summary>Player locomotion and further interactions are shut off.</summary>
        LockLocomotion,

        /// <summary>The character turns and steps onto a legal approach pose.</summary>
        Align,

        /// <summary>The hand travels to the stationary prop; the prop does not move.</summary>
        Reach,

        /// <summary>Arm IK finishes ramping to full weight and the grip error is checked.</summary>
        RampIkIn,

        /// <summary>The prop is attached to the palm and settles into the inspected pose.</summary>
        Contact,

        /// <summary>The inspected pose is held.</summary>
        Hold,

        /// <summary>The hand carries the prop back onto its support pose.</summary>
        Return,

        /// <summary>The prop is released and restored to its captured support pose.</summary>
        Support,

        /// <summary>Arm and gaze IK ramp back out to the animated pose.</summary>
        RampIkOut,

        /// <summary>Locomotion is handed back and the interaction is cleared.</summary>
        Recover
    }

    /// <summary>
    /// The two moments an interaction has to be told about rather than guess:
    /// the frame the hand actually meets the prop, and the frame the prop
    /// actually meets its support again.
    /// </summary>
    public enum EchoContactEvent
    {
        /// <summary>The hand has arrived on the grip and may take the prop.</summary>
        ReachContact,

        /// <summary>The prop is back on its support and may be released.</summary>
        SupportContact
    }

    /// <summary>
    /// The seam between the interaction state machine and whatever knows when
    /// contact happens. Today that is the authored profile timings
    /// (<see cref="EchoTimedContactSignal"/>); once real clips with animation
    /// events exist it becomes <see cref="EchoAnimationEventContactSignal"/>
    /// without the state machine changing at all.
    /// </summary>
    public interface IEchoContactSignal
    {
        /// <summary>
        /// True once the armed contact moment has happened. Meaningless until
        /// <see cref="Arm"/> has been called.
        /// </summary>
        bool HasFired { get; }

        /// <summary>
        /// Best available estimate of how far the current phase has progressed,
        /// in 0..1. Used to shape the IK ramp and to report a HUD value; it is
        /// never what decides that contact happened.
        /// </summary>
        float Progress { get; }

        /// <summary>
        /// Prepares the signal for one contact moment and clears any earlier fire.
        /// </summary>
        /// <param name="profile">The profile being played, for its timings.</param>
        /// <param name="expectedEvent">Which contact moment is being waited on.</param>
        void Arm(EchoInteractionProfile profile, EchoContactEvent expectedEvent);

        /// <summary>Cancels the wait and clears every pending fire.</summary>
        void Disarm();

        /// <summary>
        /// Advances the signal by one frame. Implementations that fire on an
        /// external event still use this to keep <see cref="Progress"/> honest.
        /// </summary>
        /// <param name="deltaTime">Seconds since the previous tick.</param>
        void Tick(float deltaTime);
    }

    /// <summary>
    /// Fires contact purely from the authored profile timings. This is what the
    /// prototype runs on, because no authored clip carries contact events yet.
    /// It is a plain class, not a component: it has no scene presence.
    /// </summary>
    public sealed class EchoTimedContactSignal : IEchoContactSignal
    {
        private const float FallbackDurationSeconds = 0.5f;

        private float duration;
        private float elapsed;
        private bool armed;

        /// <inheritdoc />
        public bool HasFired
        {
            get { return armed && elapsed >= duration; }
        }

        /// <inheritdoc />
        public float Progress
        {
            get
            {
                if (!armed)
                {
                    return 0f;
                }
                if (duration <= 0f)
                {
                    return 1f;
                }
                return Mathf.Clamp01(elapsed / duration);
            }
        }

        /// <inheritdoc />
        public void Arm(EchoInteractionProfile profile, EchoContactEvent expectedEvent)
        {
            duration = DurationFor(profile, expectedEvent);
            elapsed = 0f;
            armed = true;
        }

        /// <inheritdoc />
        public void Disarm()
        {
            armed = false;
            elapsed = 0f;
            duration = 0f;
        }

        /// <inheritdoc />
        public void Tick(float deltaTime)
        {
            if (!armed)
            {
                return;
            }
            elapsed += Mathf.Max(0f, deltaTime);
        }

        /// <summary>
        /// The authored duration of the phase that leads up to a contact moment.
        /// </summary>
        /// <param name="profile">The profile being played; null yields a safe default.</param>
        /// <param name="expectedEvent">Which contact moment is being waited on.</param>
        /// <returns>Seconds the phase is expected to take.</returns>
        internal static float DurationFor(
            EchoInteractionProfile profile,
            EchoContactEvent expectedEvent)
        {
            if (profile == null)
            {
                return FallbackDurationSeconds;
            }
            return expectedEvent == EchoContactEvent.ReachContact
                ? Mathf.Max(0.01f, profile.reachSeconds)
                : Mathf.Max(0.01f, profile.returnSeconds);
        }
    }

    /// <summary>
    /// Fires contact from AnimationEvents on the character's own clips. Add this
    /// component next to the Animator and point the events at
    /// <see cref="OnReachContact"/> and <see cref="OnSupportContact"/> by name.
    ///
    /// Progress is still estimated from the profile timings so the IK ramp has
    /// something to follow, but it is never what fires the signal. A watchdog
    /// fires anyway once the phase has run several times longer than authored,
    /// so a clip that is missing its event stalls the look of the interaction
    /// rather than deadlocking the state machine.
    /// </summary>
    [DisallowMultipleComponent]
    public sealed class EchoAnimationEventContactSignal : MonoBehaviour, IEchoContactSignal
    {
        private const float WatchdogMultiplier = 3f;

        private EchoContactEvent expectedEvent;
        private float expectedDuration;
        private float elapsed;
        private bool armed;
        private bool reachFired;
        private bool supportFired;
        private bool watchdogReported;

        /// <inheritdoc />
        public bool HasFired
        {
            get
            {
                if (!armed)
                {
                    return false;
                }
                if (expectedEvent == EchoContactEvent.ReachContact ? reachFired : supportFired)
                {
                    return true;
                }
                return HasWatchdogExpired();
            }
        }

        /// <inheritdoc />
        public float Progress
        {
            get
            {
                if (!armed)
                {
                    return 0f;
                }
                if (expectedEvent == EchoContactEvent.ReachContact ? reachFired : supportFired)
                {
                    return 1f;
                }
                if (expectedDuration <= 0f)
                {
                    return 1f;
                }
                return Mathf.Clamp01(elapsed / expectedDuration);
            }
        }

        /// <summary>
        /// Called by an AnimationEvent on the frame the reaching hand touches the
        /// prop. Safe to call when nothing is armed; the flag is cleared by the
        /// next <see cref="Arm"/>.
        /// </summary>
        public void OnReachContact()
        {
            reachFired = true;
        }

        /// <summary>
        /// Called by an AnimationEvent on the frame the prop settles back onto its
        /// support and may be released.
        /// </summary>
        public void OnSupportContact()
        {
            supportFired = true;
        }

        /// <inheritdoc />
        public void Arm(EchoInteractionProfile profile, EchoContactEvent contactEvent)
        {
            expectedEvent = contactEvent;
            expectedDuration = EchoTimedContactSignal.DurationFor(profile, contactEvent);
            elapsed = 0f;
            armed = true;
            reachFired = false;
            supportFired = false;
            watchdogReported = false;
        }

        /// <inheritdoc />
        public void Disarm()
        {
            armed = false;
            elapsed = 0f;
            reachFired = false;
            supportFired = false;
        }

        /// <inheritdoc />
        public void Tick(float deltaTime)
        {
            if (!armed)
            {
                return;
            }
            elapsed += Mathf.Max(0f, deltaTime);
        }

        private bool HasWatchdogExpired()
        {
            if (expectedDuration <= 0f || elapsed < expectedDuration * WatchdogMultiplier)
            {
                return false;
            }

            if (!watchdogReported)
            {
                watchdogReported = true;
                Debug.LogWarning(
                    $"[Echo Interaction] No {expectedEvent} animation event arrived on " +
                    $"'{name}' within {expectedDuration * WatchdogMultiplier:0.00}s. The " +
                    "interaction continued on the watchdog; add the event to the clip.");
            }
            return true;
        }
    }

    /// <summary>
    /// The single authoritative state machine for hero-prop interactions.
    ///
    /// <para>
    /// The rules it exists to enforce, in order of how easy they are to break:
    /// the hand moves to a stationary prop and never the other way round; the
    /// prop starts following the palm only once contact has been declared; that
    /// following happens inside <see cref="EchoCharacterInteractionRig.RigEvaluated"/>,
    /// after the animation graph and every constraint have solved for the frame,
    /// so the prop is never a frame behind the hand; the prop is released only
    /// once it is back on its captured support pose; and locomotion plus repeat
    /// input stay locked from <see cref="EchoInteractionState.Reserve"/> until
    /// <see cref="EchoInteractionState.Recover"/> completes.
    /// </para>
    /// <para>
    /// The machine is driven from <c>Update</c> on purpose. Every IK goal it
    /// writes has to be in place before <see cref="EchoMixamoCharacter"/>
    /// evaluates the graph in <c>LateUpdate</c>, and Unity guarantees Update
    /// ordering against LateUpdate without needing a script execution order asset.
    /// Targets are therefore authored from last frame's bone poses, which is
    /// correct: they are goals, not results. The prop's own pose is solved after
    /// the evaluation and carries no lag at all.
    /// </para>
    /// </summary>
    [DisallowMultipleComponent]
    public sealed class EchoInteractionCoordinator : MonoBehaviour
    {
        /// <summary>What one interaction id resolves to in the scene.</summary>
        private sealed class Registration
        {
            public EchoHeroProp Prop;
            public EchoInteractionStation Station;
        }

        /// <summary>Weight the arm reaches at the end of <see cref="EchoInteractionState.Reach"/>.</summary>
        private const float ReachEndWeight = 0.9f;

        /// <summary>Seconds spent finishing the arm weight once the hand is on the grip.</summary>
        private const float RampIkInSeconds = 0.15f;

        /// <summary>How long the grip is allowed to keep settling before it is accepted anyway.</summary>
        private const float GripSettleTimeoutSeconds = 0.5f;

        /// <summary>
        /// Multiple of the authored grip budget past which contact is abandoned instead
        /// of taken. Inside it the hand is close enough that closing on the prop reads as
        /// a grasp; outside it the prop would visibly jump to meet a hand that is not there.
        /// </summary>
        private const float AttachAbortBudgetMultiple = 5f;

        /// <summary>How long the body is allowed to keep settling after the align travel.</summary>
        private const float AlignSettleTimeoutSeconds = 0.6f;

        /// <summary>Foot error that still counts as "the character has settled".</summary>
        private const float AlignSettleFootToleranceMeters = 0.05f;

        /// <summary>Distance from the stand point that counts as arrived.</summary>
        private const float StandPositionToleranceMeters = 0.06f;

        /// <summary>
        /// Walking pace the approach is timed at. The align step is a short walk, not a
        /// slide: pacing it by distance is what keeps a two-centimetre adjustment quick
        /// and a metre-and-a-half approach from crossing the room in half a second.
        /// </summary>
        private const float ApproachSpeedMetersPerSecond = 1.35f;

        /// <summary>Turn rate the approach is timed at, so a spin on the spot still takes time.</summary>
        private const float ApproachTurnDegreesPerSecond = 220f;

        /// <summary>Longest an approach may take before it is treated as a bad stand point.</summary>
        private const float MaximumAlignSeconds = 4f;

        /// <summary>
        /// Shortest the inspected pose is held before the player may end it. Without a
        /// floor a mashed interact key would end the beat on the frame it began.
        /// </summary>
        private const float MinimumHoldSecondsBeforeRelease = 0.35f;

        /// <summary>Facing error that counts as arrived.</summary>
        private const float StandAngleToleranceDegrees = 7f;

        /// <summary>Per-frame root motion under which the body counts as still.</summary>
        private const float StillnessToleranceMeters = 0.004f;

        /// <summary>
        /// Slack a stance must leave between the grip and the arm at full stretch before
        /// it is accepted. This is the model's error budget, not the character's.
        /// </summary>
        private const float ReachSelectionMarginMeters = 0.01f;

        /// <summary>How far across the floor a grounded prop is pushed when it is handled.</summary>
        private const float GroundedNudgeMeters = 0.16f;

        /// <summary>How far a grounded prop is turned as it is pushed.</summary>
        private const float GroundedNudgeYawDegrees = 7f;

        /// <summary>Rise of the hand's approach arc, so it does not scrape the surface.</summary>
        private const float ReachArcMeters = 0.03f;

        /// <summary>Yaw budget for turning a prop that never leaves its support.</summary>
        private const float SupportedTurnLimitDegrees = 14f;

        /// <summary>Yaw budget for turning a prop that is held in the hand.</summary>
        private const float HeldTurnLimitDegrees = 150f;

        /// <summary>Pitch budget for tipping a held prop that has no world-up rule.</summary>
        private const float HeldPitchLimitDegrees = 60f;

        /// <summary>
        /// Height above the feet that must be clear of furniture for a stance to count as
        /// stand-able. Roughly knee height: below it is leg, above it is the part of a
        /// person that leans over a table.
        /// </summary>
        private const float LegClearanceHeightMeters = 0.55f;

        /// <summary>Capsule radius used when the character has no CharacterController.</summary>
        private const float FallbackSweepRadiusMeters = 0.28f;

        private const int StanceBufferSize = 16;

        private readonly Dictionary<string, Registration> registrations = new();
        private readonly Collider[] stanceBuffer = new Collider[StanceBufferSize];

        private EchoCharacterInteractionRig rig;
        private EchoCharacterInteractionRig subscribedRig;
        private Transform characterRoot;
        private CharacterController characterCollision;
        private EchoThirdPersonController locomotion;
        private IEchoContactSignal contactSignal = new EchoTimedContactSignal();
        private bool locomotionWasEnabled = true;

        private EchoHeroProp activeProp;
        private EchoInteractionStation activeStation;
        private EchoInteractionProfile activeProfile;
        private EchoHand primaryHand;
        private EchoHand secondaryHand;

        private Vector3 alignStartPosition;
        private Quaternion alignStartRotation = Quaternion.identity;
        private Vector3 alignTargetPosition;
        private Quaternion alignTargetRotation = Quaternion.identity;
        private Vector3 previousRootPosition;
        private float alignSeconds;
        private float plannedStoopDrop;
        private float plannedStoopHinge;
        private bool releaseRequested;

        private Vector3 restPropPosition;
        private Quaternion restPropRotation = Quaternion.identity;
        private Vector3 restGripPosition;
        private Quaternion restGripRotation = Quaternion.identity;

        private Vector3 reachStartPalmPosition;
        private Quaternion reachStartPalmRotation = Quaternion.identity;
        private Vector3 contactPalmPosition;
        private Quaternion contactPalmRotation = Quaternion.identity;
        private Vector3 holdPropLocalPosition;
        private Quaternion holdPropLocalRotation = Quaternion.identity;
        private Vector3 returnStartPalmPosition;
        private Quaternion returnStartPalmRotation = Quaternion.identity;

        private float inspectYawDegrees;
        private float inspectPitchDegrees;
        private float returnStartInspectYaw;
        private float returnStartInspectPitch;

        private float phaseElapsed;
        private float lookWeight;
        private float primaryWeight;
        private float secondaryWeight;
        private float gripPositionError = float.PositiveInfinity;
        private float gripAngleError = float.PositiveInfinity;

        /// <summary>
        /// Raised every time the machine enters a new phase, including the
        /// instantaneous phases that complete inside <see cref="TryBegin"/>.
        /// </summary>
        public event Action<EchoInteractionState> StateChanged;

        /// <summary>The phase the machine is in right now.</summary>
        public EchoInteractionState State { get; private set; } = EchoInteractionState.Idle;

        /// <summary>The interaction id being played, or an empty string when idle.</summary>
        public string ActiveInteractionId { get; private set; } = string.Empty;

        /// <summary>
        /// True from the moment <see cref="TryBegin"/> reserves an interaction until
        /// <see cref="EchoInteractionState.Recover"/> completes. Locomotion is locked
        /// and further <see cref="TryBegin"/> calls are refused for exactly this window.
        /// </summary>
        public bool IsBusy
        {
            get { return State != EchoInteractionState.Idle; }
        }

        /// <summary>The profile of the running interaction, or null when idle.</summary>
        public EchoInteractionProfile ActiveProfile
        {
            get { return activeProfile; }
        }

        /// <summary>The prop of the running interaction, or null when idle.</summary>
        public EchoHeroProp ActiveProp
        {
            get { return activeProp; }
        }

        /// <summary>The station of the running interaction, or null when idle.</summary>
        public EchoInteractionStation ActiveStation
        {
            get { return activeStation; }
        }

        /// <summary>The hand that owns the grip of the running interaction.</summary>
        public EchoHand ActiveHand
        {
            get { return primaryHand; }
        }

        /// <summary>The rig this coordinator drives; null until <see cref="Configure"/>.</summary>
        public EchoCharacterInteractionRig Rig
        {
            get { return rig; }
        }

        /// <summary>The character root this coordinator moves; null until <see cref="Configure"/>.</summary>
        public Transform CharacterRoot
        {
            get { return characterRoot; }
        }

        /// <summary>
        /// The signal that decides when contact happens. Swapping it changes how
        /// phases advance without touching the state machine; it is refused while
        /// an interaction is running so a swap cannot corrupt a live phase.
        /// </summary>
        public IEchoContactSignal ContactSignal
        {
            get { return contactSignal; }
            set
            {
                if (IsBusy)
                {
                    Debug.LogWarning(
                        "[Echo Interaction] The contact signal cannot be swapped while " +
                        $"'{ActiveInteractionId}' is running; the request was ignored.");
                    return;
                }
                contactSignal = value ?? new EchoTimedContactSignal();
            }
        }

        /// <summary>
        /// Distance in metres between the palm socket and the primary grip socket,
        /// measured after the rig solved this frame. Infinity while idle.
        /// </summary>
        public float GripPositionErrorMeters
        {
            get { return gripPositionError; }
        }

        /// <summary>
        /// Angle in degrees between the palm socket and the primary grip socket,
        /// measured after the rig solved this frame. Infinity while idle.
        /// </summary>
        public float GripAngleErrorDegrees
        {
            get { return gripAngleError; }
        }

        /// <summary>Worst foot-to-ground error reported by the rig this frame.</summary>
        public float FootErrorMeters
        {
            get { return rig != null ? rig.FootErrorMeters : 0f; }
        }

        /// <summary>Live arm IK weight of the hand that owns the grip.</summary>
        public float PrimaryHandWeight
        {
            get { return rig != null && rig.IsBuilt ? rig.GetHandWeight(primaryHand) : primaryWeight; }
        }

        /// <summary>Live arm IK weight of the supporting hand.</summary>
        public float SecondaryHandWeight
        {
            get { return rig != null && rig.IsBuilt ? rig.GetHandWeight(secondaryHand) : secondaryWeight; }
        }

        /// <summary>Live gaze weight.</summary>
        public float LookWeight
        {
            get { return lookWeight; }
        }

        /// <summary>
        /// True when the prop currently intersects something other than itself and
        /// the surface it rests on, sampled after the rig solved this frame.
        /// </summary>
        public bool IsColliding { get; private set; }

        /// <summary>Name of the first collider behind <see cref="IsColliding"/>; empty when clear.</summary>
        public string CollisionBlockerName { get; private set; } = string.Empty;

        /// <summary>Progress through the current phase in 0..1; zero while idle.</summary>
        public float PhaseProgress { get; private set; }

        /// <summary>
        /// <c>Time.frameCount</c> of the frame the prop was attached to the palm, or
        /// -1 when no attach has happened. A <c>staysSupported</c> profile never
        /// attaches, so it keeps -1 for the whole interaction by design.
        /// </summary>
        public int AttachFrameIndex { get; private set; } = -1;

        /// <summary>
        /// <c>Time.frameCount</c> of the frame the prop was released back onto its
        /// support, or -1 when no release has happened.
        /// </summary>
        public int ReleaseFrameIndex { get; private set; } = -1;

        /// <summary>
        /// True while the machine will act on <see cref="SetInspectOffset"/>, i.e.
        /// while the prop is in contact with the hand and not yet released.
        /// </summary>
        public bool AcceptsInspectInput
        {
            get
            {
                return activeProp != null &&
                    (State == EchoInteractionState.Contact ||
                        State == EchoInteractionState.Hold ||
                        State == EchoInteractionState.Return);
            }
        }

        /// <summary>The inspect turn currently applied to the prop, as (yaw, pitch) degrees.</summary>
        public Vector2 InspectOffsetDegrees
        {
            get { return new Vector2(inspectYawDegrees, inspectPitchDegrees); }
        }

        /// <summary>
        /// True while the player could end the inspected pose early with
        /// <see cref="RequestRelease"/>. Drives the prompt that tells them so.
        /// </summary>
        public bool CanReleaseEarly
        {
            get
            {
                return State == EchoInteractionState.Hold &&
                    !releaseRequested &&
                    phaseElapsed >= MinimumHoldSecondsBeforeRelease;
            }
        }

        /// <summary>
        /// Ends the inspected pose early and starts putting the prop back.
        ///
        /// <para>
        /// The authored hold is how long the beat wants to last, not how long the player
        /// wants to stand still. Whoever has already read the line should not be made to
        /// wait out the rest of it with the controls locked; the prop still travels home
        /// on the hand at its authored pace, so nothing is skipped, only shortened.
        /// </para>
        /// </summary>
        /// <returns>True when the request was accepted and the return began.</returns>
        public bool RequestRelease()
        {
            if (!CanReleaseEarly)
            {
                return false;
            }

            releaseRequested = true;
            EnterReturn();
            return true;
        }

        /// <summary>
        /// Binds the coordinator to the character it drives. Safe to call again to
        /// rebind; it re-subscribes to the rig's post-evaluation event.
        /// </summary>
        /// <param name="characterRig">The built interaction rig.</param>
        /// <param name="root">The character root transform that is moved during align.</param>
        /// <param name="playerLocomotion">Player controller to lock, or null in a lab scene.</param>
        /// <param name="signal">Contact signal to use; null selects <see cref="EchoTimedContactSignal"/>.</param>
        public void Configure(
            EchoCharacterInteractionRig characterRig,
            Transform root,
            EchoThirdPersonController playerLocomotion,
            IEchoContactSignal signal)
        {
            CancelAll();
            Unsubscribe();

            rig = characterRig;
            characterRoot = root;
            characterCollision = root != null ? root.GetComponent<CharacterController>() : null;
            locomotion = playerLocomotion;
            contactSignal = signal ?? new EchoTimedContactSignal();
            Subscribe();
        }

        /// <summary>
        /// Points an interaction id at the prop and station that serve it.
        /// </summary>
        /// <param name="interactionId">The vignette interaction id, e.g. "photograph".</param>
        /// <param name="prop">The configured hero prop.</param>
        /// <param name="station">The configured station in front of it.</param>
        /// <returns>False when the arguments cannot be used.</returns>
        public bool Register(string interactionId, EchoHeroProp prop, EchoInteractionStation station)
        {
            if (string.IsNullOrEmpty(interactionId) || prop == null || station == null)
            {
                Debug.LogError(
                    "[Echo Interaction] Register needs a non-empty id, a prop and a station " +
                    $"(got '{interactionId}').");
                return false;
            }

            registrations[interactionId] = new Registration { Prop = prop, Station = station };
            return true;
        }

        /// <summary>True when an interaction id has a prop and station bound to it.</summary>
        /// <param name="interactionId">The vignette interaction id.</param>
        /// <returns>True when <see cref="TryBegin"/> could resolve the id.</returns>
        public bool IsRegistered(string interactionId)
        {
            return !string.IsNullOrEmpty(interactionId) && registrations.ContainsKey(interactionId);
        }

        public bool TryGetRegistration(string interactionId, out EchoHeroProp prop, out EchoInteractionStation station)
        {
            if (!string.IsNullOrEmpty(interactionId) && registrations.TryGetValue(interactionId, out Registration reg))
            {
                prop = reg.Prop;
                station = reg.Station;
                return true;
            }
            prop = null;
            station = null;
            return false;
        }

        /// <summary>
        /// Drops every registration. Cancels a running interaction first so no prop
        /// is left off its support.
        /// </summary>
        public void ClearRegistrations()
        {
            CancelAll();
            registrations.Clear();
        }

        /// <summary>
        /// Validates, reserves and starts an interaction. Validation, reservation
        /// and the locomotion lock all complete inside this call — the machine has
        /// left <see cref="EchoInteractionState.Idle"/> before it returns, so no
        /// second call can slip in between checking and claiming. Observers still
        /// see Validate, Reserve and LockLocomotion through <see cref="StateChanged"/>.
        /// </summary>
        /// <param name="interactionId">The vignette interaction id to play.</param>
        /// <returns>
        /// False when the machine is busy, the data is missing, the rig is not
        /// built, no legal approach exists, or the path is blocked badly enough
        /// that the prop would be out of reach.
        /// </returns>
        public bool TryBegin(string interactionId)
        {
            if (IsBusy)
            {
                return false;
            }

            SetState(EchoInteractionState.Validate);
            if (!TryValidate(interactionId, out Registration registration,
                    out EchoInteractionProfile profile, out Vector3 standPosition,
                    out Quaternion standRotation))
            {
                SetState(EchoInteractionState.Idle);
                return false;
            }

            Reserve(interactionId, registration, profile, standPosition, standRotation);
            LockLocomotion();
            EnterAlign();
            return true;
        }

        /// <summary>
        /// Aborts whatever is running and returns to a clean idle: the prop is put
        /// back on its captured support pose, every IK weight is zero, the inspect
        /// turn is cleared and locomotion is handed back. Safe from any phase and
        /// safe to call repeatedly.
        /// </summary>
        public void CancelAll()
        {
            if (State == EchoInteractionState.Idle && activeProp == null)
            {
                return;
            }

            if (activeProp != null)
            {
                inspectYawDegrees = 0f;
                inspectPitchDegrees = 0f;
                activeProp.Detach();
                activeProp.RestoreRestPose();
            }

            contactSignal?.Disarm();
            ApplyWeights(0f, 0f);
            DriveLook(0f);
            if (rig != null && rig.IsBuilt)
            {
                rig.SetStoop(0f, 0f);
                rig.Character?.SetLocomotion(0f);
            }
            UnlockLocomotion();

            activeProp = null;
            activeStation = null;
            activeProfile = null;
            ActiveInteractionId = string.Empty;
            plannedStoopDrop = 0f;
            plannedStoopHinge = 0f;
            releaseRequested = false;
            PhaseProgress = 0f;
            gripPositionError = float.PositiveInfinity;
            gripAngleError = float.PositiveInfinity;
            IsColliding = false;
            CollisionBlockerName = string.Empty;
            SetState(EchoInteractionState.Idle);
        }

        /// <summary>
        /// Turns the prop in place about its inspect pivot. The turn is expressed
        /// as an absolute offset, not a delta, so repeated calls cannot accumulate
        /// drift, and it is re-applied after the prop has followed the palm each
        /// frame so it never fights the grip.
        ///
        /// The yaw budget is small for a prop that never leaves its support, and
        /// pitch is refused outright for a prop that has to stay level, because a
        /// pure yaw about world up cannot change the prop's tilt.
        /// </summary>
        /// <param name="yawDegrees">Turn about world up, in degrees.</param>
        /// <param name="pitchDegrees">Tip about the character's right axis, in degrees.</param>
        public void SetInspectOffset(float yawDegrees, float pitchDegrees)
        {
            if (!AcceptsInspectInput || activeProfile == null)
            {
                return;
            }

            float yawLimit = activeProfile.staysSupported
                ? SupportedTurnLimitDegrees
                : HeldTurnLimitDegrees;
            float pitchLimit = activeProfile.staysSupported || activeProfile.keepWorldUp
                ? 0f
                : HeldPitchLimitDegrees;
            inspectYawDegrees = Mathf.Clamp(yawDegrees, -yawLimit, yawLimit);
            inspectPitchDegrees = Mathf.Clamp(pitchDegrees, -pitchLimit, pitchLimit);
        }

        private void OnEnable()
        {
            Subscribe();
        }

        private void OnDisable()
        {
            CancelAll();
            Unsubscribe();
        }

        /// <summary>
        /// Advances the interaction machine by one frame delta.
        /// </summary>
        /// <param name="deltaTime">Seconds to advance by.</param>
        public void Tick(float deltaTime)
        {
            if (State == EchoInteractionState.Idle)
            {
                return;
            }

            if (!IsInteractionStillUsable())
            {
                Debug.LogWarning(
                    $"[Echo Interaction] '{ActiveInteractionId}' lost its rig or prop mid-phase " +
                    $"({State}); the interaction was cancelled.");
                CancelAll();
                return;
            }

            float clampedDeltaTime = Mathf.Max(0f, deltaTime);
            phaseElapsed += clampedDeltaTime;
            contactSignal.Tick(clampedDeltaTime);

            switch (State)
            {
                case EchoInteractionState.Align:
                    TickAlign(clampedDeltaTime);
                    break;
                case EchoInteractionState.Reach:
                    TickReach();
                    break;
                case EchoInteractionState.RampIkIn:
                    TickRampIkIn();
                    break;
                case EchoInteractionState.Contact:
                    TickContact();
                    break;
                case EchoInteractionState.Hold:
                    TickHold();
                    break;
                case EchoInteractionState.Return:
                    TickReturn();
                    break;
                case EchoInteractionState.Support:
                    TickSupport();
                    break;
                case EchoInteractionState.RampIkOut:
                    TickRampIkOut();
                    break;
                case EchoInteractionState.Recover:
                    TickRecover();
                    break;
            }

            PhaseProgress = ComputePhaseProgress();
            previousRootPosition = characterRoot.position;
        }

        private void Update()
        {
            Tick(Time.deltaTime);
        }

        /// <summary>
        /// The only place the prop is allowed to be driven from the hand. It runs
        /// at the end of the rig's own post-evaluation callback, so the bone pose it
        /// reads is this frame's solved pose and the prop never trails the palm.
        /// </summary>
        private void HandleRigEvaluated()
        {
            if (activeProp == null)
            {
                return;
            }

            activeProp.FollowAttachment();
            ApplyInspectOffset();
            MeasureGrip();
        }

        private void Subscribe()
        {
            if (rig == null || subscribedRig == rig || !isActiveAndEnabled)
            {
                return;
            }

            rig.RigEvaluated += HandleRigEvaluated;
            subscribedRig = rig;
        }

        private void Unsubscribe()
        {
            if (subscribedRig == null)
            {
                return;
            }

            subscribedRig.RigEvaluated -= HandleRigEvaluated;
            subscribedRig = null;
        }

        private bool TryValidate(
            string interactionId,
            out Registration registration,
            out EchoInteractionProfile profile,
            out Vector3 standPosition,
            out Quaternion standRotation)
        {
            registration = null;
            profile = null;
            standPosition = Vector3.zero;
            standRotation = Quaternion.identity;

            if (rig == null || !rig.IsBuilt || characterRoot == null)
            {
                Debug.LogWarning(
                    $"[Echo Interaction] '{interactionId}' was refused: the character has no " +
                    "built interaction rig.");
                return false;
            }

            if (string.IsNullOrEmpty(interactionId) ||
                !registrations.TryGetValue(interactionId, out registration) ||
                registration.Prop == null ||
                registration.Station == null)
            {
                Debug.LogWarning(
                    $"[Echo Interaction] '{interactionId}' was refused: no prop and station are " +
                    "registered for it.");
                return false;
            }

            profile = registration.Prop.Profile ?? EchoInteractionProfileCatalog.Find(interactionId);
            if (profile == null)
            {
                Debug.LogWarning(
                    $"[Echo Interaction] '{interactionId}' was refused: the prop has no profile " +
                    "and the catalog has no entry for the id.");
                return false;
            }

            if (registration.Prop.GripPrimary == null ||
                (profile.usesSecondaryHand && registration.Prop.GripSecondary == null))
            {
                Debug.LogWarning(
                    $"[Echo Interaction] '{interactionId}' was refused: the prop's grip sockets " +
                    "are missing. Call EchoHeroProp.Configure before starting an interaction.");
                return false;
            }

            if (registration.Prop.OverlapsIgnoringSupport(out string restingBlocker))
            {
                Debug.LogWarning(
                    $"[Echo Interaction] '{interactionId}' starts with the prop already " +
                    $"intersecting '{restingBlocker}'. The interaction still runs, but the " +
                    "grip will be measured against a prop that is not cleanly placed.");
            }

            EchoHand hand = profile.PrimaryHand;
            Vector3 gripPosition = registration.Prop.GripPrimary.position;
            if (!TrySelectStandPose(
                    interactionId,
                    registration,
                    hand,
                    gripPosition,
                    out standPosition,
                    out standRotation,
                    out plannedStoopDrop,
                    out plannedStoopHinge))
            {
                return false;
            }

            return true;
        }

        /// <summary>
        /// Chooses the stance the character will work from: the first candidate the
        /// station offers that she can both stand in and reach the grip from.
        ///
        /// <para>
        /// Both halves matter and neither used to be checked. A stance that is clear of
        /// collision but out of arm's reach produces the failure this replaced — the arm
        /// stretches straight, stops short, and the prop teleports to a hand that never
        /// arrived. A stance inside the furniture is one the character can never adopt at
        /// all. Walking the candidates outward from the authored distance finds the spot
        /// a person would actually choose: beside the nightstand rather than inside it.
        /// </para>
        /// </summary>
        private bool TrySelectStandPose(
            string interactionId,
            Registration registration,
            EchoHand hand,
            Vector3 gripPosition,
            out Vector3 standPosition,
            out Quaternion standRotation,
            out float stoopDrop,
            out float stoopHinge)
        {
            standPosition = characterRoot.position;
            standRotation = characterRoot.rotation;
            stoopDrop = 0f;
            stoopHinge = 0f;

            List<(Vector3 Position, Quaternion Rotation)> candidates =
                registration.Station.EnumerateStandPoses(characterRoot.position);
            if (candidates.Count == 0)
            {
                Debug.LogWarning(
                    $"[Echo Interaction] '{interactionId}' was refused: the station could not " +
                    "resolve a legal approach pose.");
                return false;
            }

            int clearStances = 0;
            float bestResidual = float.PositiveInfinity;
            bool haveBest = false;
            Vector3 bestPosition = Vector3.zero;
            Quaternion bestRotation = Quaternion.identity;

            // Every stand-able candidate is scored, and the best one wins rather than the
            // first one an optimistic model waves through. The candidates run from the
            // authored distance outward, so the first that satisfies a shallow-fold solve
            // is frequently not the one the arm can actually work from; scoring them all
            // against what the body can do at full stretch picks the stance that leaves
            // the least gap, which is the one a person would choose.
            foreach ((Vector3 position, Quaternion rotation) in candidates)
            {
                if (!IsStanceClear(position, registration.Prop.transform))
                {
                    continue;
                }
                clearStances++;

                float residual = rig.ReachResidualAt(hand, position, rotation, gripPosition);
                if (!haveBest || residual < bestResidual)
                {
                    haveBest = true;
                    bestResidual = residual;
                    bestPosition = position;
                    bestRotation = rotation;
                }
            }

            // A stance is only taken if it clears the reach with room to spare. Accepting
            // one that is exactly at the limit means trusting the model's last centimetre,
            // and the model is an approximation of a folding body — the arm then arrives
            // stretched straight and short, which the contact check has to throw away.
            // Refusing here instead picks a better stance, or refuses honestly.
            if (haveBest && bestResidual <= -ReachSelectionMarginMeters)
            {
                standPosition = bestPosition;
                standRotation = bestRotation;
                rig.TrySolveStoopAt(
                    hand,
                    bestPosition,
                    bestRotation,
                    gripPosition,
                    out stoopDrop,
                    out stoopHinge);
                return true;
            }

            if (clearStances == 0)
            {
                Debug.LogWarning(
                    $"[Echo Interaction] '{interactionId}' was refused: all {candidates.Count} " +
                    "candidate stances are blocked by scene collision, so there is nowhere to " +
                    "stand. Check the collider on whatever the prop rests on.");
                return false;
            }

            Debug.LogWarning(
                $"[Echo Interaction] '{interactionId}' was refused: {clearStances} of " +
                $"{candidates.Count} stances are stand-able but the best of them still " +
                $"leaves the grip {bestResidual * 100f:0.0}cm beyond the arm at full stretch " +
                $"(stance {bestPosition}, grip {gripPosition}, arm " +
                $"{rig.Calibration.reachMeters:0.00}m). Move the prop toward the edge of its " +
                "support, or reduce stationDistanceMeters.");
            return false;
        }

        /// <summary>
        /// True when the character's own capsule fits at a candidate stand point without
        /// intersecting anything but herself and the prop she is reaching for.
        /// </summary>
        private bool IsStanceClear(Vector3 position, Transform prop)
        {
            ResolveSweepCapsule(position, out Vector3 bottom, out Vector3 top, out float radius);
            // Only the lower body has to be clear. A person working at a nightstand or a
            // desk stands with their shins against it and leans out over the surface, and
            // the CharacterController tolerates the same thing — an overlap query on the
            // full capsule is stricter than the controller itself, and rejects stances it
            // can demonstrably walk to. Testing the whole body instead pushes the stand
            // point back until every part of her clears waist-high furniture, which is
            // roughly half a metre further than anyone stands and far enough to put the
            // grip out of reach. If a stance really is unreachable the align step catches
            // it on arrival and abandons the interaction, which is the honest backstop.
            top = new Vector3(top.x, Mathf.Min(top.y, bottom.y + LegClearanceHeightMeters), top.z);
            int hitCount = Physics.OverlapCapsuleNonAlloc(
                bottom,
                top,
                radius,
                stanceBuffer,
                Physics.DefaultRaycastLayers,
                QueryTriggerInteraction.Ignore);

            for (int index = 0; index < hitCount; index++)
            {
                Collider hit = stanceBuffer[index];
                if (hit == null || hit.transform.IsChildOf(characterRoot))
                {
                    continue;
                }
                if (prop != null && hit.transform.IsChildOf(prop))
                {
                    continue;
                }
                if (hit.name.IndexOf("Floor", StringComparison.OrdinalIgnoreCase) >= 0 ||
                    hit.name.IndexOf("Ground", StringComparison.OrdinalIgnoreCase) >= 0 ||
                    hit.bounds.max.y <= position.y + 0.12f)
                {
                    continue;
                }
                return false;
            }
            return true;
        }

        private void Reserve(
            string interactionId,
            Registration registration,
            EchoInteractionProfile profile,
            Vector3 standPosition,
            Quaternion standRotation)
        {
            SetState(EchoInteractionState.Reserve);

            activeProp = registration.Prop;
            activeStation = registration.Station;
            activeProfile = profile;
            ActiveInteractionId = interactionId;
            primaryHand = profile.PrimaryHand;
            secondaryHand = primaryHand == EchoHand.Right ? EchoHand.Left : EchoHand.Right;

            // The prop is stationary at this point, so its live pose is exactly the
            // support pose it has to be returned to, and its grip socket is exactly
            // the pose the hand has to arrive at.
            activeProp.CaptureRestPose();
            activeProp.transform.GetPositionAndRotation(out restPropPosition, out restPropRotation);
            activeProp.GripPrimary.GetPositionAndRotation(out restGripPosition, out restGripRotation);

            alignTargetPosition = standPosition;
            alignTargetRotation = standRotation;
            inspectYawDegrees = 0f;
            inspectPitchDegrees = 0f;
            releaseRequested = false;
            AttachFrameIndex = -1;
            ReleaseFrameIndex = -1;
            IsColliding = false;
            CollisionBlockerName = string.Empty;
            gripPositionError = float.PositiveInfinity;
            gripAngleError = float.PositiveInfinity;
            previousRootPosition = characterRoot.position;
        }

        private void LockLocomotion()
        {
            SetState(EchoInteractionState.LockLocomotion);
            if (locomotion != null)
            {
                // A vignette may already have taken input away for a beat of
                // dialogue, so the lock remembers what it interrupted instead of
                // handing control back to a scene that did not want it.
                locomotionWasEnabled = locomotion.AcceptsInput;
                locomotion.SetInputEnabled(false);
            }
            if (rig != null && rig.IsBuilt)
            {
                rig.SetFootGroundingEnabled(true);
            }
        }

        private void UnlockLocomotion()
        {
            if (rig != null && rig.IsBuilt)
            {
                rig.SetFootGroundingEnabled(false);
            }
            if (locomotion != null && locomotionWasEnabled)
            {
                locomotion.SetInputEnabled(true);
            }
            locomotionWasEnabled = true;
        }

        private void EnterAlign()
        {
            SetState(EchoInteractionState.Align);
            characterRoot.GetPositionAndRotation(out alignStartPosition, out alignStartRotation);

            // The approach is a walk, so it is timed like one. A fixed duration makes a
            // step of a few centimetres take as long as one of a metre and a half, and
            // the long version reads as the character skating across the floor.
            Vector3 travel = alignTargetPosition - alignStartPosition;
            travel.y = 0f;
            float turn = Quaternion.Angle(alignStartRotation, alignTargetRotation);
            alignSeconds = Mathf.Clamp(
                Mathf.Max(
                    travel.magnitude / ApproachSpeedMetersPerSecond,
                    turn / ApproachTurnDegreesPerSecond),
                Mathf.Max(0.01f, activeProfile.alignSeconds),
                MaximumAlignSeconds);
        }

        private void TickAlign(float deltaTime)
        {
            float duration = Mathf.Max(0.01f, alignSeconds);
            float travel = Mathf.SmoothStep(0f, 1f, Mathf.Clamp01(phaseElapsed / duration));
            Vector3 previous = characterRoot.position;
            MoveCharacterTo(Vector3.Lerp(alignStartPosition, alignTargetPosition, travel));
            characterRoot.rotation = Quaternion.Slerp(alignStartRotation, alignTargetRotation, travel);
            DriveLook(travel * 0.6f);
            DriveApproachLocomotion(previous, deltaTime);

            if (phaseElapsed < duration)
            {
                return;
            }

            // The grip pose is only meaningful once the root, the feet and the pelvis
            // have stopped moving. Reaching from a mid-align pose is what produces a
            // hand that arrives next to the prop instead of on it.
            bool settled = HasCharacterSettled();
            if (!settled && phaseElapsed < duration + AlignSettleTimeoutSeconds)
            {
                return;
            }

            if (!settled)
            {
                Vector3 standError = characterRoot.position - alignTargetPosition;
                standError.y = 0f;
                if (standError.magnitude > StandPositionToleranceMeters)
                {
                    // Something stopped her on the way. Reaching from here would put the
                    // hand short of the grip and then snap the prop across the gap, which
                    // is worse than simply not playing the interaction.
                    Debug.LogWarning(
                        $"[Echo Interaction] '{ActiveInteractionId}' was abandoned: the " +
                        $"character stopped {standError.magnitude:0.00}m short of her stand " +
                        "point, so the grip was never in reach.");
                    CancelAll();
                    return;
                }

                Debug.LogWarning(
                    $"[Echo Interaction] '{ActiveInteractionId}' started reaching before the body " +
                    $"settled (foot error {FootErrorMeters:0.000}m).");
            }
            DriveApproachLocomotion(characterRoot.position, deltaTime, true);
            EnterReach();
        }

        /// <summary>
        /// Feeds the character's own locomotion blend from how fast the approach is
        /// actually moving her, so the legs walk while the body travels. Locking input
        /// leaves the blend at idle, and an idle pose sliding across a floor is the
        /// single most obviously wrong thing an approach can do.
        /// </summary>
        private void DriveApproachLocomotion(Vector3 previousPosition, float deltaTime, bool stop = false)
        {
            EchoMixamoCharacter playback = rig != null ? rig.Character : null;
            if (playback == null)
            {
                return;
            }

            if (stop || deltaTime <= 0f)
            {
                playback.SetLocomotion(0f);
                return;
            }

            Vector3 moved = characterRoot.position - previousPosition;
            moved.y = 0f;
            playback.SetLocomotion(
                Mathf.Clamp01(moved.magnitude / deltaTime / ApproachSpeedMetersPerSecond));
        }

        private bool HasCharacterSettled()
        {
            if (Vector3.Distance(characterRoot.position, previousRootPosition) >
                StillnessToleranceMeters)
            {
                return false;
            }

            Vector3 standError = characterRoot.position - alignTargetPosition;
            standError.y = 0f;
            if (standError.magnitude > StandPositionToleranceMeters)
            {
                return false;
            }

            if (Quaternion.Angle(characterRoot.rotation, alignTargetRotation) >
                StandAngleToleranceDegrees)
            {
                return false;
            }

            return FootErrorMeters <= AlignSettleFootToleranceMeters;
        }

        private void EnterReach()
        {
            SetState(EchoInteractionState.Reach);
            if (rig != null && (plannedStoopDrop > 0f || plannedStoopHinge > 0f))
            {
                rig.SetStoop(plannedStoopDrop, plannedStoopHinge);
            }
            Transform palm = rig.PalmSocket(primaryHand);
            if (palm != null)
            {
                palm.GetPositionAndRotation(out reachStartPalmPosition, out reachStartPalmRotation);
            }
            else
            {
                reachStartPalmPosition = restGripPosition;
                reachStartPalmRotation = restGripRotation;
            }
            contactSignal.Arm(activeProfile, EchoContactEvent.ReachContact);
        }

        private void TickReach()
        {
            // The prop is stationary and stays stationary: the grip pose is read
            // live only so that a prop nudged by something else is still met.
            activeProp.GripPrimary.GetPositionAndRotation(
                out Vector3 gripPosition,
                out Quaternion gripRotation);

            float eased = Mathf.SmoothStep(0f, 1f, Mathf.Clamp01(contactSignal.Progress));
            Vector3 palmPosition = Vector3.Lerp(reachStartPalmPosition, gripPosition, eased);
            palmPosition += Vector3.up * (Mathf.Sin(eased * Mathf.PI) * ReachArcMeters);
            Quaternion palmRotation = Quaternion.Slerp(reachStartPalmRotation, gripRotation, eased);

            // The body starts folding toward the grip on the first frame of the reach,
            // not toward the point the hand is currently passing through. Following the
            // waypoint means the fold only begins once the hand has almost arrived, and
            // a fold takes long enough that starting it then is starting it too late —
            // the arm ends up stretched straight, a hand's width short of the grip.
            DriveStoop(gripPosition);
            DriveHand(primaryHand, palmPosition, palmRotation);
            ApplyWeights(eased * ReachEndWeight, 0f);
            DriveLook(Mathf.Lerp(0.6f, 1f, eased));

            if (contactSignal.HasFired)
            {
                EnterRampIkIn();
            }
        }

        private void EnterRampIkIn()
        {
            SetState(EchoInteractionState.RampIkIn);
            contactSignal.Disarm();
        }

        private void TickRampIkIn()
        {
            DriveStoop(activeProp.GripPrimary.position);
            HoldHandOnGrip();
            float ramp = Mathf.Clamp01(phaseElapsed / RampIkInSeconds);
            ApplyWeights(Mathf.Lerp(ReachEndWeight, 1f, ramp), 0f);
            DriveLook(1f);

            if (ramp < 1f)
            {
                return;
            }



            bool aligned =
                gripPositionError <= activeProfile.gripToleranceMeters &&
                gripAngleError <= activeProfile.gripAngleToleranceDegrees;
            if (!aligned && phaseElapsed < RampIkInSeconds + GripSettleTimeoutSeconds)
            {
                return;
            }

            if (!aligned)
            {
                // Past this much the hand plainly never arrived, and attaching anyway is
                // what makes a prop jump across the room into a palm that is still by the
                // character's side. Refusing is the honest outcome: nothing moves, and
                // the log says why. Within the margin it is a near miss worth playing —
                // a centimetre of slop reads as a hand closing on an object.
                float attachLimit = activeProfile.gripToleranceMeters * AttachAbortBudgetMultiple;
                if (gripPositionError > attachLimit)
                {
                    Debug.LogWarning(
                        $"[Echo Interaction] '{ActiveInteractionId}' was abandoned at contact: " +
                        $"the palm stopped {gripPositionError * 100f:0.0}cm from the grip, past " +
                        $"the {attachLimit * 100f:0.0}cm at which taking the prop would be a " +
                        "teleport rather than a grasp.");
                    Debug.LogWarning(
                        $"[Echo Contact Detail] Palm: {rig?.PalmSocket(primaryHand)?.position}, Grip: {activeProp?.GripPrimary?.position}, Shoulder: {rig?.ShoulderPosition(primaryHand)}, StoopDrop: {rig?.StoopDrop}, StoopHinge: {rig?.StoopHinge}, CharPos: {characterRoot?.position}");
                    CancelAll();
                    return;
                }

                Debug.LogWarning(
                    $"[Echo Interaction] '{ActiveInteractionId}' took contact with the grip " +
                    $"{gripPositionError * 100f:0.0}cm and {gripAngleError:0.0}deg out of place " +
                    $"(budget {activeProfile.gripToleranceMeters * 100f:0.0}cm / " +
                    $"{activeProfile.gripAngleToleranceDegrees:0.0}deg).");
            }
            EnterContact();
        }

        private void EnterContact()
        {
            SetState(EchoInteractionState.Contact);

            if (!activeProfile.staysSupported)
            {
                activeProp.AttachTo(rig.PalmSocket(primaryHand));
            }
            AttachFrameIndex = Time.frameCount;

            contactPalmPosition = restGripPosition;
            contactPalmRotation = restGripRotation;
            CaptureHoldPose();
        }

        /// <summary>
        /// Freezes the inspected pose in the character root's frame. Anchoring it to
        /// the eye anchor every frame would close a loop — the gaze aims at the prop,
        /// the prop is placed from the gaze — and the pose would creep. The root does
        /// not move while an interaction runs, so the frozen pose stays correct.
        /// </summary>
        private void CaptureHoldPose()
        {
            Vector3 worldPosition;
            Quaternion worldRotation;

            if (activeProfile.groundedPivot)
            {
                CaptureGroundedNudgePose(out worldPosition, out worldRotation);
            }
            else if (rig != null && rig.EyeAnchor != null)
            {
                // At EnterContact the character may be stooped forward with her head
                // pitched down toward the table. Evaluating holdLocalPositionFromEye /
                // holdLocalEulerFromEye against the stooped, pitched eye anchor would
                // leave the held prop low and tilted by the gaze pitch, which then
                // fights keepWorldUp props (like the mug) and causes a wrist-to-grip
                // angle discrepancy. Anchor to the upright eye pose in characterRoot
                // frame instead so the prop rises cleanly to upright eye level.
                float uprightEyeHeight = rig.Calibration != null && rig.Calibration.heightMeters > 0.5f
                    ? rig.Calibration.heightMeters - 0.14f
                    : (rig.EyeAnchor.position.y - characterRoot.position.y);
                Vector3 uprightEyePosition = characterRoot.position + Vector3.up * uprightEyeHeight;
                Quaternion uprightEyeRotation = characterRoot.rotation;
                worldPosition = uprightEyePosition +
                    (uprightEyeRotation * activeProfile.holdLocalPositionFromEye);
                worldRotation = uprightEyeRotation *
                    Quaternion.Euler(activeProfile.holdLocalEulerFromEye);
            }
            else
            {
                worldPosition = restPropPosition;
                worldRotation = restPropRotation;
            }

            holdPropLocalPosition = characterRoot.InverseTransformPoint(worldPosition);
            holdPropLocalRotation = Quaternion.Inverse(characterRoot.rotation) * worldRotation;
        }

        /// <summary>
        /// The pose a floor-standing object is left in after someone handles it: shifted
        /// a little across the floor and turned slightly, still flat on the ground.
        ///
        /// <para>
        /// A suitcase is not a thing anyone raises to their eyes to look at, and asking
        /// for the eye-relative hold pose every other prop uses is what had the character
        /// trying to lift a metre-and-a-third case to face height. What she actually does
        /// with it is crouch down and push it — so the "held" pose is the rest pose nudged
        /// away from her, and the grounded pivot keeps its base on the floor for the whole
        /// journey.
        /// </para>
        /// </summary>
        private void CaptureGroundedNudgePose(out Vector3 worldPosition, out Quaternion worldRotation)
        {
            worldPosition = restPropPosition;
            worldRotation = restPropRotation;
        }

        private void TickContact()
        {
            float duration = Mathf.Max(0.01f, activeProfile.settleSeconds);
            float eased = Mathf.SmoothStep(0f, 1f, Mathf.Clamp01(phaseElapsed / duration));

            if (activeProfile.staysSupported)
            {
                DriveStoop(activeProp.GripPrimary.position);
                HoldHandOnGrip();
            }
            else
            {
                ResolveHoldPalmPose(out Vector3 holdPalmPosition, out Quaternion holdPalmRotation);
                DriveStoop(holdPalmPosition);
                DriveHand(
                    primaryHand,
                    Vector3.Lerp(contactPalmPosition, holdPalmPosition, eased),
                    Quaternion.Slerp(contactPalmRotation, holdPalmRotation, eased));
            }

            DriveSecondaryHand();
            ApplyWeights(1f, activeProfile.usesSecondaryHand ? eased : 0f);
            DriveLook(1f);

            if (phaseElapsed >= duration)
            {
                SetState(EchoInteractionState.Hold);
            }
        }

        private void TickHold()
        {
            if (activeProfile.staysSupported)
            {
                DriveStoop(activeProp.GripPrimary.position);
                HoldHandOnGrip();
            }
            else
            {
                ResolveHoldPalmPose(out Vector3 holdPalmPosition, out Quaternion holdPalmRotation);
                DriveStoop(holdPalmPosition);
                DriveHand(primaryHand, holdPalmPosition, holdPalmRotation);
            }

            DriveSecondaryHand();
            ApplyWeights(1f, activeProfile.usesSecondaryHand ? 1f : 0f);
            DriveLook(1f);

            if (phaseElapsed >= Mathf.Max(0.01f, activeProfile.holdSeconds))
            {
                EnterReturn();
            }
        }

        private void EnterReturn()
        {
            SetState(EchoInteractionState.Return);
            if (activeProfile.staysSupported)
            {
                returnStartPalmPosition = restGripPosition;
                returnStartPalmRotation = restGripRotation;
            }
            else
            {
                ResolveHoldPalmPose(out returnStartPalmPosition, out returnStartPalmRotation);
            }
            returnStartInspectYaw = inspectYawDegrees;
            returnStartInspectPitch = inspectPitchDegrees;
            if (rig != null && (plannedStoopDrop > 0f || plannedStoopHinge > 0f))
            {
                rig.SetStoop(plannedStoopDrop, plannedStoopHinge);
            }
            contactSignal.Arm(activeProfile, EchoContactEvent.SupportContact);
        }

        private void TickReturn()
        {
            float eased = Mathf.SmoothStep(0f, 1f, Mathf.Clamp01(contactSignal.Progress));
            DriveStoop(restGripPosition);
            DriveHand(
                primaryHand,
                Vector3.Lerp(returnStartPalmPosition, restGripPosition, eased),
                Quaternion.Slerp(returnStartPalmRotation, restGripRotation, eased));
            DriveSecondaryHand();
            ApplyWeights(1f, activeProfile.usesSecondaryHand ? 1f - eased * 0.35f : 0f);
            DriveLook(1f);

            // The turn has to be gone before the prop is put down, otherwise the
            // restored support pose would not be the pose that was captured.
            inspectYawDegrees = Mathf.Lerp(returnStartInspectYaw, 0f, eased);
            inspectPitchDegrees = Mathf.Lerp(returnStartInspectPitch, 0f, eased);

            if (contactSignal.HasFired)
            {
                EnterSupport();
            }
        }

        private void EnterSupport()
        {
            SetState(EchoInteractionState.Support);
            contactSignal.Disarm();
            inspectYawDegrees = 0f;
            inspectPitchDegrees = 0f;
            DriveStoop(restGripPosition);
            DriveHand(primaryHand, restGripPosition, restGripRotation);
        }

        private void TickSupport()
        {
            DriveStoop(restGripPosition);
            DriveHand(primaryHand, restGripPosition, restGripRotation);

            activeProp.Detach(true);
            activeProp.RestoreRestPose();
            ReleaseFrameIndex = Time.frameCount;

            EnterRampIkOut();
        }

        private void EnterRampIkOut()
        {
            SetState(EchoInteractionState.RampIkOut);
        }

        private void TickRampIkOut()
        {
            float duration = Mathf.Max(0.01f, activeProfile.recoverySeconds);
            float eased = Mathf.SmoothStep(0f, 1f, Mathf.Clamp01(phaseElapsed / duration));
            HoldHandOnGrip();
            ApplyWeights(
                1f - eased,
                activeProfile.usesSecondaryHand ? (1f - eased) * 0.65f : 0f);
            DriveLook(1f - eased);
            // Stand back up on the way out, in step with the arm letting go. Written
            // after HoldHandOnGrip because that call solves the stoop the grip needs.
            rig.SetStoop(plannedStoopDrop * (1f - eased), plannedStoopHinge * (1f - eased));

            if (phaseElapsed >= duration)
            {
                SetState(EchoInteractionState.Recover);
                ApplyWeights(0f, 0f);
                DriveLook(0f);
                rig.SetStoop(0f, 0f);
            }
        }

        private void TickRecover()
        {
            UnlockLocomotion();
            activeProp = null;
            activeStation = null;
            activeProfile = null;
            ActiveInteractionId = string.Empty;
            SetState(EchoInteractionState.Idle);
            PhaseProgress = 0f;
        }

        private void SetState(EchoInteractionState next)
        {
            if (State == next)
            {
                return;
            }

            State = next;
            phaseElapsed = 0f;
            if (next == EchoInteractionState.Idle)
            {
                PhaseProgress = 0f;
            }
            StateChanged?.Invoke(next);
        }

        private float ComputePhaseProgress()
        {
            if (activeProfile == null)
            {
                return 0f;
            }

            switch (State)
            {
                case EchoInteractionState.Align:
                    return Mathf.Clamp01(phaseElapsed / Mathf.Max(0.01f, activeProfile.alignSeconds));
                case EchoInteractionState.Reach:
                case EchoInteractionState.Return:
                    return Mathf.Clamp01(contactSignal.Progress);
                case EchoInteractionState.RampIkIn:
                    return Mathf.Clamp01(phaseElapsed / RampIkInSeconds);
                case EchoInteractionState.Contact:
                    return Mathf.Clamp01(phaseElapsed / Mathf.Max(0.01f, activeProfile.settleSeconds));
                case EchoInteractionState.Hold:
                    return Mathf.Clamp01(phaseElapsed / Mathf.Max(0.01f, activeProfile.holdSeconds));
                case EchoInteractionState.RampIkOut:
                    return Mathf.Clamp01(phaseElapsed / Mathf.Max(0.01f, activeProfile.recoverySeconds));
                case EchoInteractionState.Idle:
                    return 0f;
                default:
                    return 1f;
            }
        }

        private bool IsInteractionStillUsable()
        {
            return rig != null &&
                rig.IsBuilt &&
                characterRoot != null &&
                activeProp != null &&
                activeProfile != null &&
                activeProp.GripPrimary != null;
        }

        private void MoveCharacterTo(Vector3 desiredPosition)
        {
            characterRoot.position = desiredPosition;
            Physics.SyncTransforms();
        }

        private void HoldHandOnGrip()
        {
            if (activeProp.GripPrimary == null)
            {
                return;
            }

            activeProp.GripPrimary.GetPositionAndRotation(
                out Vector3 gripPosition,
                out Quaternion gripRotation);
            DriveHand(primaryHand, gripPosition, gripRotation);
        }

        private void DriveSecondaryHand()
        {
            if (!activeProfile.usesSecondaryHand || activeProp.GripSecondary == null)
            {
                return;
            }

            // The second hand follows the prop; it never drives it. The prop's pose
            // comes from the primary grip alone, so this target is simply wherever
            // the secondary grip socket has ended up.
            activeProp.GripSecondary.GetPositionAndRotation(
                out Vector3 gripPosition,
                out Quaternion gripRotation);
            DriveHand(secondaryHand, gripPosition, gripRotation);
        }

        /// <summary>
        /// Folds the body to whatever the current hand target needs and no further.
        ///
        /// <para>
        /// Recomputing this every frame rather than freezing the stoop chosen at validate
        /// time is what produces the right shape of motion for free: the character bends
        /// down to take the photograph off the nightstand, then straightens as the same
        /// hand carries it up to her eyes, because the target moved and the required
        /// stoop fell to zero with it. A suitcase handle that never rises keeps her low
        /// for the same reason.
        /// </para>
        /// </summary>
        private void DriveStoop(Vector3 palmDestination)
        {
            if (rig == null || !rig.IsBuilt)
            {
                return;
            }

            rig.DriveStoopToward(primaryHand, palmDestination);
        }

        private void DriveHand(EchoHand hand, Vector3 palmPosition, Quaternion palmRotation)
        {
            // The rig owns the offset between the hand bone it solves and the palm socket
            // a grip is authored against, so the conversion belongs there.
            rig.SetPalmTarget(hand, palmPosition, palmRotation);
        }

        /// <summary>
        /// The palm pose that puts the prop on the frozen inspected pose. It is the
        /// exact inverse of <see cref="EchoHeroProp.FollowAttachment"/>, so the prop
        /// lands where it was asked to instead of near it.
        /// </summary>
        private void ResolveHoldPalmPose(out Vector3 palmPosition, out Quaternion palmRotation)
        {
            Vector3 propPosition = characterRoot.TransformPoint(holdPropLocalPosition);
            Quaternion propRotation = characterRoot.rotation * holdPropLocalRotation;
            // Read straight off the prop's own grip socket rather than re-deriving it
            // from the profile: the socket already carries the prop's import scale and
            // the correction from its pivot to the authored origin, and re-deriving it
            // here is how the two drift apart.
            Quaternion gripLocalRotation = activeProp.GripPrimary.localRotation;
            Vector3 gripLocalPosition = Vector3.Scale(
                activeProp.GripPrimary.localPosition,
                activeProp.transform.lossyScale);
            palmRotation = propRotation * gripLocalRotation;
            palmPosition = propPosition + propRotation * gripLocalPosition;
        }

        private void ApplyWeights(float primary, float secondary)
        {
            primaryWeight = Mathf.Clamp01(primary);
            secondaryWeight = Mathf.Clamp01(secondary);
            if (rig == null)
            {
                return;
            }

            rig.SetHandWeight(primaryHand, primaryWeight);
            rig.SetHandWeight(secondaryHand, secondaryWeight);
        }

        private void DriveLook(float weight)
        {
            lookWeight = Mathf.Clamp01(weight);
            if (rig == null)
            {
                return;
            }

            if (activeProp != null && activeProp.LookTarget != null)
            {
                rig.SetLookTarget(activeProp.LookTarget.position);
            }
            rig.SetLookWeight(lookWeight);
        }

        /// <summary>
        /// Re-applies the inspect turn on top of the pose the prop has just been
        /// solved into. It is rebuilt from a known base pose every frame rather than
        /// accumulated onto the live transform, so holding a key cannot spin the prop
        /// away and releasing it restores the pose exactly.
        /// </summary>
        private void ApplyInspectOffset()
        {
            if (activeProfile == null ||
                (Mathf.Abs(inspectYawDegrees) < 0.01f && Mathf.Abs(inspectPitchDegrees) < 0.01f))
            {
                return;
            }

            Vector3 basePosition;
            Quaternion baseRotation;
            if (activeProp.IsAttached)
            {
                activeProp.transform.GetPositionAndRotation(out basePosition, out baseRotation);
            }
            else
            {
                basePosition = restPropPosition;
                baseRotation = restPropRotation;
            }

            Vector3 pivot = basePosition + baseRotation * Vector3.Scale(
                activeProp.InspectPivot != null
                    ? activeProp.InspectPivot.localPosition
                    : activeProfile.inspectPivotLocalPosition,
                activeProp.transform.lossyScale);

            Quaternion turn = Quaternion.AngleAxis(inspectYawDegrees, Vector3.up);
            if (Mathf.Abs(inspectPitchDegrees) > 0.01f && characterRoot != null)
            {
                Vector3 pitchAxis = characterRoot.right;
                pitchAxis.y = 0f;
                if (pitchAxis.sqrMagnitude > 0.0001f)
                {
                    turn = Quaternion.AngleAxis(inspectPitchDegrees, pitchAxis.normalized) * turn;
                }
            }

            activeProp.transform.SetPositionAndRotation(
                pivot + turn * (basePosition - pivot),
                turn * baseRotation);
        }

        private void MeasureGrip()
        {
            Transform palm = rig != null ? rig.PalmSocket(primaryHand) : null;
            gripPositionError = activeProp.GripPositionErrorMeters(palm);
            gripAngleError = activeProp.GripAngleErrorDegrees(palm);
            IsColliding = activeProp.OverlapsIgnoringSupport(out string blocker);
            CollisionBlockerName = blocker;
        }

        private void ResolveSweepCapsule(
            Vector3 origin,
            out Vector3 bottom,
            out Vector3 top,
            out float radius)
        {
            if (characterCollision != null)
            {
                radius = Mathf.Max(0.05f, characterCollision.radius - characterCollision.skinWidth);
                Vector3 centre = origin + characterCollision.center;
                float half = Mathf.Max(radius, characterCollision.height * 0.5f) - radius;
                bottom = centre - Vector3.up * half;
                top = centre + Vector3.up * half;
                return;
            }

            radius = FallbackSweepRadiusMeters;
            bottom = origin + Vector3.up * radius;
            top = origin + Vector3.up * Mathf.Max(radius * 2f, 1.5f);
        }
    }
}
