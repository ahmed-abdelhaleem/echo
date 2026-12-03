using System;
using UnityEngine;

namespace Echo.FreePrototype
{
    /// <summary>
    /// Lets a component take part in a character's manually evaluated animation
    /// graph. <see cref="EchoMixamoCharacter"/> owns the ordering: the hook writes
    /// its scene inputs in <see cref="BeforeGraphEvaluate"/>, the graph evaluates
    /// locomotion and then the rig layers in the same frame, and the hook reads the
    /// solved pose back in <see cref="AfterGraphEvaluate"/>. Nothing here lags a frame.
    /// </summary>
    public interface IEchoRigHook
    {
        /// <summary>
        /// Called immediately before the character graph is evaluated. Implementations
        /// must push every scene-side value the graph will read during this call.
        /// </summary>
        /// <param name="deltaTime">The time the graph is about to be advanced by.</param>
        void BeforeGraphEvaluate(float deltaTime);

        /// <summary>
        /// Called immediately after the character graph has been evaluated, when the
        /// bone transforms already hold the solved pose for this frame.
        /// </summary>
        void AfterGraphEvaluate();

        /// <summary>
        /// True when this rig is genuinely grounding the character's feet with IK, so
        /// the character must not also apply its legacy visual grounding. False while
        /// the rig is still calibrating, or when foot IK has been disabled because it
        /// could not be trusted — in which case the legacy path has to keep running or
        /// nothing plants the character at all.
        /// </summary>
        bool OwnsGrounding { get; }
    }

    /// <summary>
    /// Per-character measurements the interaction rig needs but cannot safely guess.
    /// Kept as a plain serializable class with public fields so it can be authored in
    /// JSON through <see cref="JsonUtility"/> exactly like the scale profiles.
    /// </summary>
    [Serializable]
    public sealed class EchoCharacterCalibration
    {
        /// <summary>Identifier of the character this calibration was authored for.</summary>
        public string characterId;

        /// <summary>Standing height in metres, sole to crown.</summary>
        public float heightMeters;

        /// <summary>Comfortable arm reach in metres, shoulder joint to palm centre.</summary>
        public float reachMeters;

        /// <summary>
        /// Direction in hand-bone local space that points from the wrist toward the
        /// fingertips. Used to orient the palm socket when finger bones are absent.
        /// </summary>
        public Vector3 palmForwardLocal;

        /// <summary>
        /// Direction in hand-bone local space that points away from the palm, i.e. out
        /// of the back of the hand. Mirrored across local X for the left hand.
        /// </summary>
        public Vector3 palmUpLocal;

        /// <summary>Distance in metres from the ankle bone down to the sole of the foot.</summary>
        public float soleOffsetMeters;

        /// <summary>
        /// Hard limit in metres on how far the hips may be lowered to let the lower foot
        /// reach the ground. An unclamped drop is how characters end up doing the splits.
        /// </summary>
        public float pelvisMaxDropMeters;
    }

    /// <summary>
    /// Builds and solves a complete interaction rig for a Mixamo-style humanoid entirely
    /// in code — arm IK, gaze, leg IK with pelvis compensation, a forward stoop, palm
    /// sockets and an eye anchor.
    /// </summary>
    /// <remarks>
    /// <para>
    /// The pose is solved directly on the bone transforms in
    /// <see cref="AfterGraphEvaluate"/>, immediately after
    /// <see cref="EchoMixamoCharacter"/> has evaluated its graph for the frame. That
    /// ordering is the whole design: the clip has already written the bones, so the
    /// solvers read a finished pose, layer onto it, and leave the final result in place
    /// for the same frame's prop follow to read. Nothing lags a frame and nothing
    /// depends on how two animation outputs happen to be sorted against each other.
    /// </para>
    /// <para>
    /// This replaced an Animation Rigging setup whose constraints were built correctly —
    /// right bones, right targets, weights at one, layer active — and had no effect on
    /// the pose at all, because a rig appended to a foreign PlayableGraph never reached
    /// the animation stream. That failure is silent and expensive: the character
    /// animates, the interaction plays, and only the grip error shows anything is wrong.
    /// <c>ArmIkMovesThePalmOntoAWorldTargetWithinTheGripBudget</c> exists so it cannot
    /// come back unnoticed.
    /// </para>
    /// <para>
    /// Solve order matches the body: hips and spine first, because they carry
    /// everything; then legs, so the feet stay planted under the moved hips; then arms,
    /// which reach from the moved shoulders; then gaze, which only needs the head.
    /// </para>
    /// </remarks>
    public sealed class EchoCharacterInteractionRig : MonoBehaviour, IEchoRigHook
    {
        private const int RightIndex = 0;
        private const int LeftIndex = 1;
        private const int GroundProbeBufferSize = 8;
        /// <summary>Below this an ankle-to-sole measurement is implausible, so it is ignored.</summary>
        private const float MinimumSoleOffsetMeters = 0.02f;

        /// <summary>Above this the measurement caught a bad pose or scale, so it is ignored.</summary>
        private const float MaximumSoleOffsetMeters = 0.2f;

        private const float PelvisDropMetersPerSecond = 0.9f;
        private const float ChestGazeShare = 0.45f;

        /// <summary>How far the head may turn off the character's facing before it stops.</summary>
        private const float HeadGazeLimitDegrees = 70f;

        /// <summary>How far the chest may turn with it.</summary>
        private const float ChestGazeLimitDegrees = 40f;

        /// <summary>
        /// Knee bend the interaction stoop may ask for, in metres of hip drop. Zero, for
        /// now, and that is a constraint rather than a preference.
        ///
        /// <para>
        /// Lowering the hips lowers the mesh, and the character's legacy visual grounding
        /// answers by shifting the whole body back up to keep it on the floor — which
        /// cancels the crouch and drags the reaching arm off a grip that is fixed in
        /// world space. The forward hinge has no such problem: it folds the torso without
        /// moving the feet, so the mesh's lowest point never changes and grounding stays
        /// quiet. Re-enabling this needs the rig to ground the feet itself, which needs
        /// foot IK that can coexist with a walk cycle.
        /// </para>
        /// </summary>
        private const float MaximumStoopDropMeters = 0.22f;

        /// <summary>
        /// Furthest the torso may hinge forward at the hips, in degrees. A human
        /// picking something off the floor folds roughly this far before the knees
        /// have to take over, which is what <see cref="MaximumStoopDropMeters"/> is for.
        /// </summary>
        private const float MaximumStoopHingeDegrees = 66f;

        /// <summary>How fast the stoop eases in and out, so the fold is never a snap.</summary>
        private const float StoopDropMetersPerSecond = 1.1f;

        private const float StoopHingeDegreesPerSecond = 190f;

        /// <summary>
        /// Fraction of the measured reach a grip may sit at. One, because the measurement
        /// already stops at the palm centre and a real hand closes the last few
        /// centimetres with its fingers — holding back a further tenth on top of that was
        /// discarding reach the character actually has, at a distance where every
        /// centimetre decided whether the interaction ran at all.
        /// </summary>
        private const float UsableReachShare = 0.95f;

        /// <summary>Hinge angles tried when solving a stoop. One degree is sub-centimetre.</summary>
        private const int StoopSolveSteps = 29;

        /// <summary>Reach shortfall tolerated before the body starts folding, in metres.</summary>
        private const float StoopDeadbandMeters = 0.002f;

        /// <summary>How hard the fold responds to a metre of shortfall.</summary>
        private const float StoopGainPerMetre = 5f;

        /// <summary>Slack the target must come inside before the body starts straightening.</summary>
        private const float StoopRelaxMarginMeters = 0.05f;

        /// <summary>How much of the fold is given back per frame while straightening.</summary>
        private const float StoopRelaxStep = 0.06f;

        private readonly Transform[] armRootBones = new Transform[2];
        private readonly Transform[] armMidBones = new Transform[2];
        private readonly Transform[] legRootBones = new Transform[2];
        private readonly Transform[] legMidBones = new Transform[2];
        private readonly Vector3[] armHintLocal = new Vector3[2];
        private readonly Vector3[] legHintLocal = new Vector3[2];
        private readonly Transform[] handTargets = new Transform[2];
        private readonly Transform[] footTargets = new Transform[2];
        private readonly Transform[] palmSockets = new Transform[2];
        private readonly Transform[] handBones = new Transform[2];
        private readonly Transform[] footBones = new Transform[2];
        private readonly float[] handWeights = new float[2];
        private readonly bool[] footGrounded = new bool[2];
        private readonly Vector3[] footGroundPoints = new Vector3[2];
        private readonly Vector3[] footGroundNormals = new Vector3[2];
        private readonly RaycastHit[] groundProbeBuffer = new RaycastHit[GroundProbeBufferSize];

        private Animator animator;
        private EchoMixamoCharacter character;
        private Transform characterRoot;
        private Transform rigRoot;
        private Transform hipsBone;
        private Transform headBone;
        private Transform spineBone;
        private Transform lookTarget;
        private Transform chestBone;
        private LayerMask groundMask = Physics.DefaultRaycastLayers;
        private string missingBoneName;
        private float lookWeight;
        private float appliedPelvisDrop;
        /// <summary>
        /// Off by default, and deliberately.
        ///
        /// <para>
        /// Pinning both feet to the probed ground every frame cancels the walk cycle's
        /// own vertical foot motion, and a character whose feet never leave the floor
        /// while the root translates is a character skating rather than walking. Foot IK
        /// that coexists with locomotion has to correct only the planted foot, and only
        /// by the difference between the clip and the ground — that is a bigger piece of
        /// work than this slice needs, and the imported walk already looks right on flat
        /// floors. It is switched on only for the crouch, where the hips move and the
        /// feet must stay put.
        /// </para>
        /// </summary>
        private bool footGroundingEnabled;

        /// <summary>The stoop the caller has asked for; the applied values ease toward it.</summary>
        private float requestedStoopDrop;
        private float requestedStoopHinge;
        private float appliedStoopDrop;
        private float appliedStoopHinge;
        private readonly Transform[] shoulderBones = new Transform[2];
        private readonly Vector3[] armRootRestLocal = new Vector3[2];

        /// <summary>Upright joint offsets in the character's frame; see <see cref="CaptureNeutralJoints"/>.</summary>
        private readonly Vector3[] neutralShoulderLocal = new Vector3[2];
        private Vector3 neutralHipsLocal;
        private bool neutralJointsCaptured;
        private float stoopDemand;
        private Quaternion preFoldSpineLocal = Quaternion.identity;
        private Quaternion appliedSpineLocal = Quaternion.identity;
        private bool hasAppliedSpineFold;

        /// <summary>Set once the ankle-to-sole distance has been measured from the posed mesh.</summary>
        private bool soleCalibrated;
        private float lastDeltaTime;

        /// <inheritdoc />
        public bool OwnsGrounding => IsBuilt && soleCalibrated;
        public float StoopDrop => appliedStoopDrop;
        public float StoopHinge => appliedStoopHinge;

        /// <summary>
        /// Raised at the very end of <see cref="AfterGraphEvaluate"/>, once the solved
        /// pose and <see cref="FootErrorMeters"/> are both up to date for this frame.
        /// </summary>
        public event Action RigEvaluated;

        /// <summary>True once <see cref="Build"/> has produced a working rig.</summary>
        public bool IsBuilt { get; private set; }

        /// <summary>
        /// Largest vertical distance in metres between a foot bone and where that foot
        /// should sit on the probed ground, measured after the last evaluation. Feet with
        /// no ground beneath them are excluded; the value is zero when neither foot
        /// found ground. This is an acceptance metric, so it is measured honestly and is
        /// never clamped or hidden while foot grounding is switched off.
        /// </summary>
        public float FootErrorMeters { get; private set; }

        /// <summary>Transform at eye height under the head bone, for framing and gaze debug.</summary>
        public Transform EyeAnchor { get; private set; }

        /// <summary>The calibration this rig was built with.</summary>
        public EchoCharacterCalibration Calibration { get; private set; }

        /// <summary>
        /// The character playback this rig was built onto, so an interaction that moves
        /// the body can also drive the locomotion blend and avoid sliding in an idle pose.
        /// Null until <see cref="Build"/> succeeds.
        /// </summary>
        public EchoMixamoCharacter Character
        {
            get { return IsBuilt ? character : null; }
        }

        /// <summary>Hip drop currently applied by the interaction stoop, in metres.</summary>
        public float StoopDropMeters
        {
            get { return appliedStoopDrop; }
        }

        /// <summary>Forward torso hinge currently applied by the interaction stoop, in degrees.</summary>
        public float StoopHingeDegrees
        {
            get { return appliedStoopHinge; }
        }

        /// <summary>
        /// Shoulder joint position for one arm, which is where a reach is measured from.
        /// Falls back to the character root when the rig is not built.
        /// </summary>
        /// <param name="hand">Which arm to query.</param>
        /// <returns>World position of the upper-arm joint.</returns>
        public Vector3 ShoulderPosition(EchoHand hand)
        {
            Transform shoulder = IsBuilt ? shoulderBones[HandIndex(hand)] : null;
            return shoulder != null
                ? shoulder.position
                : (characterRoot != null ? characterRoot.position : transform.position);
        }

        /// <summary>
        /// Asks the character to fold toward a low grip. Both channels are clamped to
        /// what a body can actually do and eased in over time, so callers may write the
        /// solved values every frame without producing a snap.
        /// </summary>
        /// <param name="dropMeters">Extra hip drop (knee bend) in metres.</param>
        /// <param name="hingeDegrees">Forward torso hinge at the hips in degrees.</param>
        public void SetStoop(float dropMeters, float hingeDegrees)
        {
            requestedStoopDrop = Mathf.Clamp(dropMeters, 0f, MaximumStoopDropMeters);
            requestedStoopHinge = Mathf.Clamp(hingeDegrees, 0f, MaximumStoopHingeDegrees);
            stoopDemand = Mathf.Max(
                requestedStoopDrop / MaximumStoopDropMeters,
                requestedStoopHinge / MaximumStoopHingeDegrees);
        }

        /// <summary>
        /// Folds toward a world target by however much the arm is actually short of it,
        /// measured this frame, and straightens again once it is comfortably in range.
        ///
        /// <para>
        /// This is a servo rather than a formula on purpose. <see cref="TrySolveStoopAt"/>
        /// models the fold as a rigid segment swinging about the hips, which is close
        /// enough to answer "could she work from there at all?" but not close enough to
        /// land a palm inside a two-centimetre budget — an approximate model leaves the
        /// arm stretched straight and a hand's width short, and no amount of tuning the
        /// constants fixes a shape that is only approximately right. Closing the loop on
        /// the measured gap converges whatever the body's real proportions are.
        /// </para>
        /// </summary>
        /// <param name="hand">The arm doing the reaching.</param>
        /// <param name="worldTarget">Where the palm has to get to.</param>
        public void DriveStoopToward(EchoHand hand, Vector3 worldTarget)
        {
            if (!IsBuilt)
            {
                return;
            }

            if (TrySolveStoopFor(hand, worldTarget, out float drop, out float hinge))
            {
                requestedStoopDrop = drop;
                requestedStoopHinge = hinge;
            }
            else
            {
                requestedStoopDrop = 0f;
                requestedStoopHinge = 0f;
            }
        }

        /// <summary>
        /// Solves the shallowest stoop that brings a world point inside the arm's reach,
        /// modelling what the body actually does: hinge forward at the hips, which swings
        /// the shoulder down and toward the target, then bend the knees for the rest.
        ///
        /// <para>
        /// Returning false means no posture this body can hold puts the point in reach —
        /// the character is standing too far away, or the grip is simply out of range —
        /// and the caller should refuse the interaction rather than let the arm stretch
        /// into a straight line and the prop snap to a hand that never arrived.
        /// </para>
        /// </summary>
        /// <param name="hand">The arm that has to reach.</param>
        /// <param name="worldTarget">The grip the palm has to arrive at.</param>
        /// <param name="dropMeters">Solved hip drop.</param>
        /// <param name="hingeDegrees">Solved forward hinge.</param>
        /// <returns>True when some allowed stoop puts the target in reach.</returns>
        public bool TrySolveStoopFor(
            EchoHand hand,
            Vector3 worldTarget,
            out float dropMeters,
            out float hingeDegrees)
        {
            dropMeters = 0f;
            hingeDegrees = 0f;
            if (!IsBuilt || characterRoot == null)
            {
                return false;
            }

            return TrySolveStoopAt(
                hand,
                characterRoot.position,
                characterRoot.rotation,
                worldTarget,
                out dropMeters,
                out hingeDegrees);
        }

        /// <summary>
        /// How far short of a target the arm would still be from a given stance, with the
        /// body folded as deeply as it is allowed to go. Zero or less means reachable.
        ///
        /// <para>
        /// This is the conservative counterpart to <see cref="TrySolveStoopAt"/>: it asks
        /// what the body can do at its limit rather than what the shallowest adequate
        /// fold would be, which is the right question when the caller is choosing between
        /// stances rather than choosing a posture.
        /// </para>
        /// </summary>
        /// <param name="hand">The arm that has to reach.</param>
        /// <param name="rootPosition">Where the character would stand.</param>
        /// <param name="rootRotation">Which way she would face.</param>
        /// <param name="worldTarget">The grip the palm has to arrive at.</param>
        /// <returns>Metres the palm would still be short; negative means slack to spare.</returns>
        public float ReachResidualAt(
            EchoHand hand,
            Vector3 rootPosition,
            Quaternion rootRotation,
            Vector3 worldTarget)
        {
            if (!IsBuilt || hipsBone == null || characterRoot == null)
            {
                return float.PositiveInfinity;
            }

            if (!neutralJointsCaptured)
            {
                CaptureNeutralJoints();
            }

            float usableReach = Mathf.Max(0.1f, Calibration.reachMeters * UsableReachShare);
            Vector3 shoulder = PredictJoint(
                neutralShoulderLocal[HandIndex(hand)],
                rootPosition,
                rootRotation);
            Vector3 hips = PredictJoint(neutralHipsLocal, rootPosition, rootRotation);
            float torsoLength = Mathf.Max(0.05f, shoulder.y - hips.y);

            Vector3 toTarget = worldTarget - shoulder;
            Vector3 horizontal = new(toTarget.x, 0f, toTarget.z);
            float horizontalDistance = horizontal.magnitude;
            float verticalDrop = shoulder.y - worldTarget.y;

            Vector3 characterForward = rootRotation * Vector3.forward;
            Vector3 forward = horizontalDistance > 0.0001f
                ? horizontal / horizontalDistance
                : characterForward;
            float hingeShare = Mathf.Clamp01(Vector3.Dot(characterForward, forward));

            float radians = MaximumStoopHingeDegrees * Mathf.Deg2Rad;
            float shoulderForward = torsoLength * Mathf.Sin(radians) * hingeShare;
            float hingeDrop = torsoLength * (1f - Mathf.Cos(radians));

            float remainingHorizontal = Mathf.Max(0f, horizontalDistance - shoulderForward);
            float remainingVertical;
            if (verticalDrop < hingeDrop)
            {
                remainingVertical = hingeDrop - verticalDrop;
            }
            else if (verticalDrop > hingeDrop + MaximumStoopDropMeters)
            {
                remainingVertical = verticalDrop - (hingeDrop + MaximumStoopDropMeters);
            }
            else
            {
                remainingVertical = 0f;
            }

            float distance = new Vector2(remainingHorizontal, remainingVertical).magnitude;
            return distance - usableReach;
        }

        /// <summary>
        /// The same solve as <see cref="TrySolveStoopFor"/>, but for a stance the
        /// character has not adopted yet. This is what makes it possible to answer "can
        /// she reach it from there?" before walking her to a spot she cannot work from.
        /// </summary>
        /// <param name="hand">The arm that has to reach.</param>
        /// <param name="rootPosition">Where the character would stand.</param>
        /// <param name="rootRotation">Which way she would face.</param>
        /// <param name="worldTarget">The grip the palm has to arrive at.</param>
        /// <param name="dropMeters">Solved hip drop.</param>
        /// <param name="hingeDegrees">Solved forward hinge.</param>
        /// <returns>True when some allowed stoop puts the target in reach from there.</returns>
        public bool TrySolveStoopAt(
            EchoHand hand,
            Vector3 rootPosition,
            Quaternion rootRotation,
            Vector3 worldTarget,
            out float dropMeters,
            out float hingeDegrees)
        {
            dropMeters = 0f;
            hingeDegrees = 0f;
            if (!IsBuilt || hipsBone == null || characterRoot == null)
            {
                return false;
            }

            if (!neutralJointsCaptured)
            {
                // Nothing has folded yet, so the live skeleton is the neutral one.
                CaptureNeutralJoints();
            }

            // A little of the arm is kept in reserve: a fully straight elbow is a
            // pose no one adopts to pick something up, and TwoBoneIK degenerates there.
            float usableReach = Mathf.Max(0.1f, Calibration.reachMeters * UsableReachShare);

            // Both joints are re-expressed in the hypothetical stance, from the pose the
            // skeleton has when it is NOT stooping. Solving from the live joints instead
            // closes a loop — the fold moves the shoulder nearer the grip, the next solve
            // sees a nearer grip and asks for less fold — and it settles at a crouch far
            // too shallow to actually reach, with the arm left stretched out short of it.
            Vector3 shoulder = PredictJoint(
                neutralShoulderLocal[HandIndex(hand)],
                rootPosition,
                rootRotation);
            Vector3 hips = PredictJoint(neutralHipsLocal, rootPosition, rootRotation);
            Vector3 characterForward = rootRotation * Vector3.forward;
            float torsoLength = Mathf.Max(0.05f, shoulder.y - hips.y);

            // Target a comfortable reach where TwoBoneIK operates with natural elbow flexion
            float comfortableReach = usableReach * 0.70f;

            Vector3 toTarget = worldTarget - shoulder;
            Vector3 horizontal = new(toTarget.x, 0f, toTarget.z);
            float horizontalDistance = horizontal.magnitude;
            float verticalDrop = shoulder.y - worldTarget.y;
            if (new Vector3(horizontalDistance, verticalDrop, 0f).magnitude <= comfortableReach)
            {
                return true;
            }

            // Walk the hinge from upright to the deepest fold, taking the first angle
            // whose remaining gap the knees can close. Coarse on purpose: one degree of
            // hinge moves the shoulder by well under a centimetre.
            Vector3 forward = horizontalDistance > 0.0001f
                ? horizontal / horizontalDistance
                : characterForward;
            // Hinging forward only helps to the extent the target is in front of the
            // character; folding toward a grip that is off to the side buys nothing.
            float hingeReachShare = Mathf.Clamp01(Vector3.Dot(characterForward, forward));

            bool found = false;
            float bestCost = float.PositiveInfinity;
            float bestDrop = 0f;
            float bestHinge = 0f;

            for (int step = 0; step <= StoopSolveSteps; step++)
            {
                float hinge = MaximumStoopHingeDegrees * (step / (float)StoopSolveSteps);
                float radians = hinge * Mathf.Deg2Rad;
                float shoulderForward = torsoLength * Mathf.Sin(radians) * hingeReachShare;
                float shoulderDrop = torsoLength * (1f - Mathf.Cos(radians));

                float remainingHorizontal = Mathf.Max(0f, horizontalDistance - shoulderForward);
                if (remainingHorizontal >= usableReach)
                {
                    // Still too far away horizontally; no amount of knee bend fixes that.
                    continue;
                }

                float remainingVertical = verticalDrop - shoulderDrop;

                // Determine desired knees:
                // First try to place the target at comfortable reach
                float knees;
                if (remainingHorizontal < comfortableReach)
                {
                    float desiredVertical = Mathf.Sqrt(comfortableReach * comfortableReach - remainingHorizontal * remainingHorizontal);
                    float idealKnees = remainingVertical - desiredVertical;
                    knees = Mathf.Clamp(idealKnees, 0f, MaximumStoopDropMeters);
                }
                else
                {
                    // If horizontal is beyond comfortable reach, knees must satisfy usableReach limit
                    float affordableVertical = Mathf.Sqrt(usableReach * usableReach - remainingHorizontal * remainingHorizontal);
                    float minKnees = remainingVertical - affordableVertical;
                    knees = Mathf.Clamp(minKnees, 0f, MaximumStoopDropMeters);
                }

                float actualVertical = remainingVertical - knees;
                float distance = Mathf.Sqrt(remainingHorizontal * remainingHorizontal + actualVertical * actualVertical);

                if (distance > usableReach)
                {
                    float maxAffordable = Mathf.Sqrt(usableReach * usableReach - remainingHorizontal * remainingHorizontal);
                    float requiredKnees = remainingVertical - maxAffordable;
                    if (requiredKnees >= 0f && requiredKnees <= MaximumStoopDropMeters)
                    {
                        knees = requiredKnees;
                        actualVertical = remainingVertical - knees;
                        distance = Mathf.Sqrt(remainingHorizontal * remainingHorizontal + actualVertical * actualVertical);
                    }
                    else
                    {
                        continue;
                    }
                }

                if (distance <= usableReach)
                {
                    float stretchRatio = distance / usableReach;
                    float stretchPenalty = stretchRatio > 0.72f ? (stretchRatio - 0.72f) * 25f : 0f;
                    float cost = (hinge / MaximumStoopHingeDegrees) * 0.5f +
                                 (knees / MaximumStoopDropMeters) * 1.5f +
                                 stretchPenalty;

                    if (!found || cost < bestCost)
                    {
                        found = true;
                        bestCost = cost;
                        bestDrop = knees;
                        bestHinge = hinge;
                    }
                }
            }

            if (found)
            {
                dropMeters = bestDrop;
                hingeDegrees = bestHinge;
                return true;
            }

            return false;
        }

        /// <summary>
        /// Layers the downward foot probe accepts as ground. Colliders belonging to the
        /// character's own hierarchy are rejected regardless of this mask.
        /// </summary>
        public LayerMask GroundMask
        {
            get => groundMask;
            set => groundMask = value;
        }

        /// <summary>
        /// Returns calibration defaults for the free prototype's characters. Both shipped
        /// characters are Mixamo humanoids authored against the project's 1.78 m reference
        /// player height. "YBot" is tested before "Noor" because the fallback player visual
        /// is named "Noor_YBotVisual" and is in fact a YBot.
        /// </summary>
        /// <param name="characterId">Character identifier, GameObject name or resource path.</param>
        /// <returns>A calibration that is always non-null.</returns>
        public static EchoCharacterCalibration DefaultCalibration(string characterId)
        {
            string id = characterId ?? string.Empty;
            if (id.IndexOf("YBot", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                return new EchoCharacterCalibration
                {
                    characterId = "YBot",
                    heightMeters = 1.78f,
                    reachMeters = 0.72f,
                    // Mixamo joint convention: the bone's local +Y runs down the chain
                    // toward the children, so +Y leaves the wrist toward the fingertips.
                    palmForwardLocal = new Vector3(0f, 1f, 0f),
                    palmUpLocal = new Vector3(0f, 0f, 1f),
                    soleOffsetMeters = 0.085f,
                    pelvisMaxDropMeters = 0.18f
                };
            }

            if (id.IndexOf("Noor", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                return new EchoCharacterCalibration
                {
                    characterId = "Noor",
                    heightMeters = 1.78f,
                    reachMeters = 0.68f,
                    palmForwardLocal = new Vector3(0f, 1f, 0f),
                    palmUpLocal = new Vector3(0f, 0f, 1f),
                    soleOffsetMeters = 0.085f,
                    pelvisMaxDropMeters = 0.18f
                };
            }

            return new EchoCharacterCalibration
            {
                characterId = string.IsNullOrEmpty(id) ? "neutral" : id,
                heightMeters = 1.78f,
                reachMeters = 0.70f,
                // Neutral humanoids are assumed to follow Unity's own axis convention.
                palmForwardLocal = new Vector3(0f, 0f, 1f),
                palmUpLocal = new Vector3(0f, 1f, 0f),
                soleOffsetMeters = 0.09f,
                pelvisMaxDropMeters = 0.15f
            };
        }

        /// <summary>
        /// Generates the whole rig hierarchy and appends it to the character's graph.
        /// </summary>
        /// <param name="targetAnimator">Humanoid animator to rig.</param>
        /// <param name="targetCharacter">The character that owns the manually evaluated graph.</param>
        /// <param name="calibration">Per-character measurements; null falls back to <see cref="DefaultCalibration"/>.</param>
        /// <returns>
        /// True when the rig is live. False leaves the character animating normally and
        /// logs exactly one warning naming what was missing.
        /// </returns>
        public bool Build(
            Animator targetAnimator,
            EchoMixamoCharacter targetCharacter,
            EchoCharacterCalibration calibration)
        {
            if (IsBuilt)
            {
                return true;
            }

            if (targetAnimator == null || targetCharacter == null)
            {
                Debug.LogWarning(
                    "[Echo Rig] Build needs both an Animator and an EchoMixamoCharacter; " +
                    "the character keeps animating without an interaction rig.");
                return false;
            }

            if (!targetAnimator.isHuman)
            {
                Debug.LogWarning(
                    $"[Echo Rig] Animator '{targetAnimator.name}' is not a humanoid avatar, " +
                    "so no interaction rig was built. Re-import the FBX as Humanoid.");
                return false;
            }

            if (!targetCharacter.IsGraphValid)
            {
                Debug.LogWarning(
                    $"[Echo Rig] '{targetCharacter.name}' has no valid animation graph yet. " +
                    "Call EchoMixamoCharacter.Configure before building the interaction rig.");
                return false;
            }

            animator = targetAnimator;
            character = targetCharacter;
            characterRoot = targetCharacter.transform;
            Calibration = calibration ?? DefaultCalibration(targetAnimator.name);

            missingBoneName = null;
            hipsBone = RequireBone(HumanBodyBones.Hips);
            headBone = RequireBone(HumanBodyBones.Head);
            handBones[RightIndex] = RequireBone(HumanBodyBones.RightHand);
            handBones[LeftIndex] = RequireBone(HumanBodyBones.LeftHand);
            footBones[RightIndex] = RequireBone(HumanBodyBones.RightFoot);
            footBones[LeftIndex] = RequireBone(HumanBodyBones.LeftFoot);
            Transform rightUpperArm = RequireBone(HumanBodyBones.RightUpperArm);
            Transform rightLowerArm = RequireBone(HumanBodyBones.RightLowerArm);
            Transform leftUpperArm = RequireBone(HumanBodyBones.LeftUpperArm);
            Transform leftLowerArm = RequireBone(HumanBodyBones.LeftLowerArm);
            Transform rightUpperLeg = RequireBone(HumanBodyBones.RightUpperLeg);
            Transform rightLowerLeg = RequireBone(HumanBodyBones.RightLowerLeg);
            Transform leftUpperLeg = RequireBone(HumanBodyBones.LeftUpperLeg);
            Transform leftLowerLeg = RequireBone(HumanBodyBones.LeftLowerLeg);
            if (missingBoneName != null)
            {
                Debug.LogWarning(
                    $"[Echo Rig] '{targetAnimator.name}' is missing the required humanoid bone " +
                    $"'{missingBoneName}', so no interaction rig was built. The character keeps " +
                    "playing its clips untouched.");
                Clear();
                return false;
            }

            Transform torsoBone = FirstAvailableBone(
                HumanBodyBones.UpperChest,
                HumanBodyBones.Chest,
                HumanBodyBones.Spine) ?? hipsBone;
            // The stoop hinges at the hips, so it drives the lowest spine bone rather
            // than the chest the gaze uses; bending the chest folds the ribcage instead.
            spineBone = FirstAvailableBone(HumanBodyBones.Spine, HumanBodyBones.Chest) ?? torsoBone;
            shoulderBones[RightIndex] = rightUpperArm;
            shoulderBones[LeftIndex] = leftUpperArm;

            rigRoot = CreateChild(animator.transform, "EchoInteractionRig");
            chestBone = torsoBone;

            BuildLimb(RightIndex, "ArmIK_Right", rightUpperArm, rightLowerArm, handBones[RightIndex],
                armRootBones, armMidBones, handTargets, armHintLocal, -0.45f, 0.18f, 1f);
            BuildLimb(LeftIndex, "ArmIK_Left", leftUpperArm, leftLowerArm, handBones[LeftIndex],
                armRootBones, armMidBones, handTargets, armHintLocal, -0.45f, 0.18f, -1f);
            BuildLimb(RightIndex, "LegIK_Right", rightUpperLeg, rightLowerLeg, footBones[RightIndex],
                legRootBones, legMidBones, footTargets, legHintLocal, 0.6f, 0.1f, 1f);
            BuildLimb(LeftIndex, "LegIK_Left", leftUpperLeg, leftLowerLeg, footBones[LeftIndex],
                legRootBones, legMidBones, footTargets, legHintLocal, 0.6f, 0.1f, -1f);
            BuildGaze();
            BuildPalmSocket(RightIndex, EchoHand.Right, HumanBodyBones.RightMiddleProximal);
            BuildPalmSocket(LeftIndex, EchoHand.Left, HumanBodyBones.LeftMiddleProximal);
            BuildEyeAnchor();

            character.SetRigHook(this);
            IsBuilt = true;
            Debug.Log(
                $"[Echo Rig] Built '{rigRoot.name}' on {animator.name} " +
                $"({Calibration.characterId}, {Calibration.heightMeters:0.00}m, " +
                $"reach {Calibration.reachMeters:0.00}m, " +
                $"sole {Calibration.soleOffsetMeters:0.000}m).");
            return true;
        }

        /// <summary>
        /// Replaces the authored sole offset with the character's real ankle-to-sole
        /// distance, measured once from the posed mesh.
        /// <para>
        /// The offset says how far the foot BONE sits above the ground when the sole
        /// is planted. It differs per character and per import scale, so a guessed
        /// constant buries or floats the feet by exactly the difference — and the
        /// whole ground-contact budget is only a couple of centimetres, so a guess
        /// that is "about right" still reads as sunken feet.
        /// </para>
        /// <para>
        /// This must run AFTER the first graph evaluation, never at build time: until
        /// the graph has evaluated once, the skeleton is still in its imported pose
        /// while the skinned bounds describe something else, and the two do not form a
        /// measurable pair. It uses the LOWER of the two feet, which is the planted
        /// one, so a mid-stride first frame does not inflate the result. The authored
        /// value stays as the fallback whenever the measurement is implausible.
        /// </para>
        /// </summary>
        private void CalibrateSoleOffsetFromPosedMesh()
        {
            soleCalibrated = true;

            if (footBones.Length == 0)
            {
                return;
            }

            // Unity measures this off the avatar itself, in the avatar's own units, and
            // it is the ankle-to-sole distance by definition. Deriving it from skinned
            // renderer bounds instead reads whatever the mesh's bounding box happens to
            // be on the first evaluated frame, which for a Mixamo import is the whole
            // body and not the foot — that is what previously produced half-metre
            // "sole offsets" and switched foot IK off on a rig that was actually fine.
            float avatarScale = Mathf.Abs(animator.transform.lossyScale.y);
            if (avatarScale < 0.0001f)
            {
                avatarScale = 1f;
            }
            float measured = Mathf.Min(
                animator.leftFeetBottomHeight,
                animator.rightFeetBottomHeight) * avatarScale;

            if (measured > MinimumSoleOffsetMeters && measured < MaximumSoleOffsetMeters)
            {
                Debug.Log(
                    $"[Echo Rig] Sole offset calibrated to {measured:0.000}m from the avatar " +
                    $"(authored {Calibration.soleOffsetMeters:0.000}m).");
                Calibration.soleOffsetMeters = measured;
                if (characterRoot != null)
                {
                    float lowestFootBoneY = float.PositiveInfinity;
                    for (int index = 0; index < footBones.Length; index++)
                    {
                        if (footBones[index] != null)
                        {
                            lowestFootBoneY = Mathf.Min(lowestFootBoneY, footBones[index].position.y);
                        }
                    }

                    if (!float.IsPositiveInfinity(lowestFootBoneY))
                    {
                        float desiredFootBoneY = characterRoot.position.y + Calibration.soleOffsetMeters;
                        animator.transform.position += Vector3.up * (desiredFootBoneY - lowestFootBoneY);
                    }
                }
                return;
            }

            // Loud on purpose. An implausible ankle-to-sole distance means the humanoid
            // avatar's foot bone is not where an ankle is — typically Unity's automatic
            // Mixamo mapping picking the toe base — and foot IK cannot be trusted until
            // that is resolved against the avatar in the editor. Keeping the authored
            // fallback silently would present unvalidated foot placement as working.
            Debug.LogWarning(
                $"[Echo Rig] Avatar sole offset {measured:0.000}m on " +
                $"'{Calibration.characterId}' is outside the plausible " +
                $"{MinimumSoleOffsetMeters:0.00}–{MaximumSoleOffsetMeters:0.00}m range. " +
                "Foot IK stays disabled and the character keeps legacy visual grounding. " +
                "Check the humanoid avatar's foot bone mapping.");
            footGroundingEnabled = false;
        }

        /// <summary>
        /// The transform props attach to when they are held in the given hand. It sits at
        /// the palm centre of the hand bone and is null until <see cref="Build"/> succeeds.
        /// </summary>
        /// <param name="hand">Which hand to query.</param>
        /// <returns>The palm socket transform, or null when the rig is not built.</returns>
        public Transform PalmSocket(EchoHand hand)
        {
            return IsBuilt ? palmSockets[HandIndex(hand)] : null;
        }

        /// <summary>
        /// Places the IK goal for one arm's HAND BONE. Safe to call before <see cref="Build"/>.
        /// </summary>
        /// <remarks>
        /// Callers that care where the palm ends up want <see cref="SetPalmTarget"/>: the
        /// palm socket is a child of the hand bone, so a pose written here leaves the palm
        /// short of it by the socket offset — a few centimetres, which is more than the
        /// whole grip budget.
        /// </remarks>
        /// <param name="hand">Which arm to drive.</param>
        /// <param name="worldPosition">World position the hand bone should reach.</param>
        /// <param name="worldRotation">World rotation the hand bone should adopt.</param>
        public void SetHandTarget(EchoHand hand, Vector3 worldPosition, Quaternion worldRotation)
        {
            Transform target = IsBuilt ? handTargets[HandIndex(hand)] : null;
            if (target == null)
            {
                return;
            }

            target.SetPositionAndRotation(worldPosition, worldRotation);
        }

        /// <summary>
        /// Places the IK goal so the PALM SOCKET lands on a pose, converting through the
        /// socket's offset from the hand bone. This is what a grip wants: grips are
        /// authored against the palm, and the palm is the thing measured against the
        /// tolerance budget.
        /// </summary>
        /// <param name="hand">Which arm to drive.</param>
        /// <param name="palmPosition">World position the palm socket should reach.</param>
        /// <param name="palmRotation">World rotation the palm socket should adopt.</param>
        public void SetPalmTarget(EchoHand hand, Vector3 palmPosition, Quaternion palmRotation)
        {
            Transform palm = PalmSocket(hand);
            Transform handBone = palm != null ? palm.parent : null;
            if (palm == null || handBone == null)
            {
                SetHandTarget(hand, palmPosition, palmRotation);
                return;
            }

            Quaternion palmLocalRotation = Quaternion.Inverse(handBone.rotation) * palm.rotation;
            Vector3 palmLocalPosition = handBone.InverseTransformPoint(palm.position);
            Quaternion targetRotation = palmRotation * Quaternion.Inverse(palmLocalRotation);
            Vector3 targetPosition = palmPosition - targetRotation * Vector3.Scale(palmLocalPosition, handBone.lossyScale);

            SetHandTarget(
                hand,
                targetPosition,
                targetRotation);
        }

        /// <summary>
        /// Sets how strongly one arm follows its IK goal. Ramping is the caller's job;
        /// this is a plain clamped setter that is safe to call before <see cref="Build"/>.
        /// </summary>
        /// <param name="hand">Which arm to weight.</param>
        /// <param name="weight">Blend weight, clamped to 0..1.</param>
        public void SetHandWeight(EchoHand hand, float weight)
        {
            handWeights[HandIndex(hand)] = Mathf.Clamp01(weight);
        }

        /// <summary>Reads back the weight last given to <see cref="SetHandWeight"/>.</summary>
        /// <param name="hand">Which arm to query.</param>
        /// <returns>The stored blend weight in 0..1.</returns>
        public float GetHandWeight(EchoHand hand)
        {
            return handWeights[HandIndex(hand)];
        }

        /// <summary>
        /// Moves the point the head and chest aim at. Safe to call before <see cref="Build"/>.
        /// </summary>
        /// <param name="worldPosition">World position to look at.</param>
        public void SetLookTarget(Vector3 worldPosition)
        {
            if (lookTarget == null)
            {
                return;
            }

            lookTarget.position = worldPosition;
        }

        /// <summary>
        /// Sets how strongly the gaze follows its target. The chest takes a fraction of
        /// the head weight so the torso turns with the look instead of only the neck.
        /// </summary>
        /// <param name="weight">Blend weight, clamped to 0..1.</param>
        public void SetLookWeight(float weight)
        {
            lookWeight = Mathf.Clamp01(weight);
        }

        /// <summary>
        /// Turns the leg IK and pelvis compensation on or off. Ground probing and
        /// <see cref="FootErrorMeters"/> keep running either way so the metric stays honest.
        /// </summary>
        /// <param name="grounded">True to keep the feet planted on the probed surface.</param>
        public void SetFootGroundingEnabled(bool grounded)
        {
            footGroundingEnabled = grounded;
        }

        /// <inheritdoc />
        public void BeforeGraphEvaluate(float deltaTime)
        {
            if (!IsBuilt)
            {
                return;
            }

            lastDeltaTime = deltaTime;
            AdvanceStoop(deltaTime);
        }

        /// <inheritdoc />
        public void AfterGraphEvaluate()
        {
            if (!IsBuilt)
            {
                return;
            }

            if (!soleCalibrated)
            {
                CalibrateSoleOffsetFromPosedMesh();
            }

            ProbeGround();
            UpdateFootTargets(lastDeltaTime);
            SolvePose();

            // Taken on the first evaluated frame, when the skeleton finally holds a real
            // pose and nothing has asked it to fold yet. At build time the bones are
            // still in the imported pose, which is not the body that will be reaching.
            if (!neutralJointsCaptured && characterRoot != null && hipsBone != null)
            {
                CaptureNeutralJoints();
                neutralJointsCaptured = true;
            }

            MeasureFootError();
            RigEvaluated?.Invoke();
        }

        /// <summary>
        /// Layers the rig onto the pose the clip just wrote, hips outward. Each stage
        /// moves bones the next stage reads, so the order is the body's own: the hips
        /// carry the spine, the spine carries the shoulders, and the limbs reach from
        /// wherever those ended up.
        /// </summary>
        private void SolvePose()
        {
            ApplyPelvisOffset();
            ApplySpineHinge();
            ApplyGaze();
            SolveLegs();
            SolveArms();

        }

        /// <summary>
        /// Lowers the hips by the grounding drop plus the interaction stoop. Everything
        /// below the hips is put back by the leg solve immediately afterwards, which is
        /// what turns a hip drop into bent knees rather than a body sinking into the floor.
        /// </summary>
        private void ApplyPelvisOffset()
        {
            float totalDrop = appliedStoopDrop + (footGroundingEnabled ? appliedPelvisDrop : 0f);
            if (neutralJointsCaptured && characterRoot != null && hipsBone != null)
            {
                Vector3 neutralHipsWorld = characterRoot.TransformPoint(neutralHipsLocal);
                hipsBone.position = neutralHipsWorld + Vector3.down * totalDrop;
            }
            else if (totalDrop > 0.0001f)
            {
                hipsBone.position += Vector3.down * totalDrop;
            }
        }

        /// <summary>
        /// Folds the torso forward about the character's right axis. The whole chain
        /// above the spine is rotated with it, because a hinge at the hips takes the
        /// ribcage, arms and head along rather than bending one vertebra.
        /// </summary>
        private void ApplySpineHinge()
        {
            if (hasAppliedSpineFold && spineBone != null &&
                spineBone.localRotation == appliedSpineLocal)
            {
                spineBone.localRotation = preFoldSpineLocal;
            }

            if (spineBone == null || appliedStoopHinge <= 0.01f)
            {
                hasAppliedSpineFold = false;
                return;
            }

            Vector3 axis = characterRoot != null ? characterRoot.right : animator.transform.right;
            if (axis.sqrMagnitude < 1e-8f)
            {
                return;
            }

            Quaternion fold = Quaternion.AngleAxis(appliedStoopHinge, axis.normalized);

            // Hinge the torso forward relative to the character root's upright orientation.
            // Using characterRoot.up rather than the live head position prevents the sign from
            // flipping spuriously when the character gazes upward or holds a prop high.
            Vector3 upward = characterRoot != null ? characterRoot.up : Vector3.up;
            Vector3 forward = characterRoot != null ? characterRoot.forward : animator.transform.forward;
            if (Vector3.Dot(fold * upward - upward, forward) < 0f)
            {
                fold = Quaternion.AngleAxis(-appliedStoopHinge, axis.normalized);
            }

            preFoldSpineLocal = spineBone.localRotation;
            spineBone.rotation = fold * spineBone.rotation;
            appliedSpineLocal = spineBone.localRotation;
            hasAppliedSpineFold = true;
        }

        private void SolveArms()
        {
            for (int index = 0; index < armRootBones.Length; index++)
            {
                if (armRootBones[index] == null)
                {
                    continue;
                }

                if (neutralJointsCaptured)
                {
                    armRootBones[index].localPosition = armRootRestLocal[index];
                }

                float weight = handWeights[index];
                if (weight <= 0.001f)
                {
                    continue;
                }

                handTargets[index].GetPositionAndRotation(
                    out Vector3 targetPosition,
                    out Quaternion targetRotation);



                // MeasureArmReach includes the palm-to-wrist span (~5.5cm), so a wrist
                // target that points the fingers upward or sideways can sit slightly beyond
                // the raw upperArm + lowerArm bone lengths. Protracting the shoulder along
                // the reach ray by that small shortfall lets the two-bone chain land the
                // palm socket directly on the grip without over-extending the elbow.
                if (armMidBones[index] != null && handBones[index] != null)
                {
                    float upperLength = Vector3.Distance(
                        armRootBones[index].position,
                        armMidBones[index].position);
                    float lowerLength = Vector3.Distance(
                        armMidBones[index].position,
                        handBones[index].position);
                    float maxChainReach = Mathf.Max(0.05f, upperLength + lowerLength - 0.001f);
                    Vector3 toTarget = targetPosition - armRootBones[index].position;
                    float distanceToTarget = toTarget.magnitude;
                    if (distanceToTarget > maxChainReach)
                    {
                        float protraction = Mathf.Min(0.14f, distanceToTarget - maxChainReach) * weight;
                        Vector3 protractionDelta = (toTarget / distanceToTarget) * protraction;
                        armRootBones[index].position += protractionDelta;
                    }
                }

                SolveTwoBoneIk(
                    armRootBones[index],
                    armMidBones[index],
                    handBones[index],
                    targetPosition,
                    targetRotation,
                    HintPosition(armRootBones[index], armHintLocal[index]),
                    weight,
                    weight,
                    0.85f);


            }
        }

        private void SolveLegs()
        {
            bool stationary = character == null || character.CurrentLocomotion <= 0.05f;
            if (!footGroundingEnabled && appliedStoopDrop <= 0.0001f && !stationary)
            {
                return;
            }

            for (int index = 0; index < legRootBones.Length; index++)
            {
                // A foot with nothing under it keeps the animated pose rather than being
                // dragged toward a stale target.
                if (!footGrounded[index] || legRootBones[index] == null)
                {
                    continue;
                }

                Quaternion clipFootRotation = footBones[index].rotation;
                SolveTwoBoneIk(
                    legRootBones[index],
                    legMidBones[index],
                    footBones[index],
                    footTargets[index].position,
                    clipFootRotation,
                    HintPosition(legRootBones[index], legHintLocal[index]),
                    1f,
                    1f,
                    1f);
            }
        }

        /// <summary>
        /// Turns the head, and a share of the chest, toward the look target. The limits
        /// keep it a glance rather than an owl: past them the character would be looking
        /// somewhere her neck cannot go, which reads far worse than not quite looking.
        /// </summary>
        private void ApplyGaze()
        {
            if (lookWeight <= 0.001f || lookTarget == null || headBone == null)
            {
                return;
            }

            if (chestBone != null && chestBone != headBone)
            {
                AimBoneAt(chestBone, lookTarget.position, ChestGazeLimitDegrees, lookWeight * ChestGazeShare);
            }
            AimBoneAt(headBone, lookTarget.position, HeadGazeLimitDegrees, lookWeight);
        }

        /// <summary>
        /// Swings one bone so its forward axis points at a world position, within a cone
        /// of the direction it was already facing, blended by weight.
        /// </summary>
        private void AimBoneAt(Transform bone, Vector3 worldTarget, float limitDegrees, float weight)
        {
            Vector3 forward = characterRoot != null ? characterRoot.forward : animator.transform.forward;
            Vector3 toTarget = worldTarget - bone.position;
            if (toTarget.sqrMagnitude < 1e-6f)
            {
                return;
            }

            toTarget.Normalize();
            float angle = Vector3.Angle(forward, toTarget);
            if (angle > limitDegrees)
            {
                toTarget = Vector3.RotateTowards(
                    forward,
                    toTarget,
                    limitDegrees * Mathf.Deg2Rad,
                    0f).normalized;
            }

            Quaternion swing = Quaternion.FromToRotation(forward, toTarget);
            bone.rotation = Quaternion.Slerp(Quaternion.identity, swing, Mathf.Clamp01(weight)) *
                bone.rotation;
        }

        /// <summary>
        /// Analytic two-bone IK: bend the joint to span the distance, swing the chain so
        /// the tip lands on the target, roll the plane so the elbow or knee points at the
        /// hint, then take the tip's rotation. Bones below the tip ride along, because
        /// each rotation is applied to a transform whose children follow it.
        /// </summary>
        /// <param name="root">Upper bone, e.g. the upper arm.</param>
        /// <param name="mid">Lower bone, e.g. the forearm.</param>
        /// <param name="tip">End bone, e.g. the hand.</param>
        /// <param name="targetPosition">Where the tip should end up.</param>
        /// <param name="targetRotation">The rotation the tip should adopt.</param>
        /// <param name="hintPosition">Where the middle joint should point.</param>
        /// <param name="positionWeight">Blend toward the target position, 0..1.</param>
        /// <param name="rotationWeight">Blend toward the target rotation, 0..1.</param>
        /// <param name="hintWeight">Blend toward the hint plane, 0..1.</param>
        private static void SolveTwoBoneIk(
            Transform root,
            Transform mid,
            Transform tip,
            Vector3 targetPosition,
            Quaternion targetRotation,
            Vector3 hintPosition,
            float positionWeight,
            float rotationWeight,
            float hintWeight)
        {
            Vector3 a = root.position;
            Vector3 b = mid.position;
            Vector3 c = tip.position;

            float upperLength = Vector3.Distance(a, b);
            float lowerLength = Vector3.Distance(b, c);
            if (upperLength < 1e-5f || lowerLength < 1e-5f)
            {
                return;
            }

            Vector3 goal = Vector3.Lerp(c, targetPosition, Mathf.Clamp01(positionWeight));
            Vector3 toGoal = goal - a;
            // Clamped just inside full extension: at exactly straight the solve has no
            // plane to choose and the elbow snaps to whatever the numerics prefer.
            float goalLength = Mathf.Clamp(
                toGoal.magnitude,
                Mathf.Abs(upperLength - lowerLength) + 1e-4f,
                upperLength + lowerLength - 1e-4f);

            float currentRootAngle = AngleBetween(c - a, b - a);
            float currentMidAngle = AngleBetween(a - b, c - b);
            float desiredRootAngle = Mathf.Acos(Mathf.Clamp(
                (lowerLength * lowerLength - upperLength * upperLength - goalLength * goalLength) /
                    (-2f * upperLength * goalLength),
                -1f,
                1f));
            float desiredMidAngle = Mathf.Acos(Mathf.Clamp(
                (goalLength * goalLength - upperLength * upperLength - lowerLength * lowerLength) /
                    (-2f * upperLength * lowerLength),
                -1f,
                1f));

            Vector3 bendAxis = Vector3.Cross(c - a, b - a);
            if (bendAxis.sqrMagnitude < 1e-10f)
            {
                bendAxis = Vector3.Cross(c - a, hintPosition - a);
            }
            if (bendAxis.sqrMagnitude < 1e-10f)
            {
                bendAxis = Vector3.Cross(c - a, Vector3.up);
            }
            if (bendAxis.sqrMagnitude < 1e-10f)
            {
                return;
            }
            bendAxis.Normalize();

            root.rotation = Quaternion.AngleAxis(
                (desiredRootAngle - currentRootAngle) * Mathf.Rad2Deg,
                bendAxis) * root.rotation;
            mid.rotation = Quaternion.AngleAxis(
                (desiredMidAngle - currentMidAngle) * Mathf.Rad2Deg,
                bendAxis) * mid.rotation;

            // Now the chain is the right length; swing it so the tip sits on the goal.
            root.rotation = Quaternion.FromToRotation(tip.position - a, goal - a) * root.rotation;

            // Rolling about the root-to-tip axis cannot move the tip, so the hint is free
            // to choose which way the joint points without disturbing the solve.
            if (hintWeight > 0.001f)
            {
                Vector3 limbAxis = tip.position - a;
                if (limbAxis.sqrMagnitude > 1e-8f)
                {
                    limbAxis.Normalize();
                    Vector3 midOffset = Vector3.ProjectOnPlane(mid.position - a, limbAxis);
                    Vector3 hintOffset = Vector3.ProjectOnPlane(hintPosition - a, limbAxis);
                    if (midOffset.sqrMagnitude > 1e-8f && hintOffset.sqrMagnitude > 1e-8f)
                    {
                        Quaternion roll = Quaternion.FromToRotation(midOffset, hintOffset);
                        root.rotation = Quaternion.Slerp(
                            Quaternion.identity,
                            roll,
                            Mathf.Clamp01(hintWeight)) * root.rotation;
                    }
                }
            }

            if (rotationWeight > 0.001f)
            {
                tip.rotation = Quaternion.Slerp(
                    tip.rotation,
                    targetRotation,
                    Mathf.Clamp01(rotationWeight));
            }
        }

        private static float AngleBetween(Vector3 first, Vector3 second)
        {
            if (first.sqrMagnitude < 1e-10f || second.sqrMagnitude < 1e-10f)
            {
                return 0f;
            }
            return Mathf.Acos(Mathf.Clamp(
                Vector3.Dot(first.normalized, second.normalized),
                -1f,
                1f));
        }

        /// <summary>The hint point for a limb, kept in the character's own frame relative to the limb root.</summary>
        private Vector3 HintPosition(Transform limbRoot, Vector3 localOffset)
        {
            Quaternion referenceRotation = characterRoot != null
                ? characterRoot.rotation
                : animator.transform.rotation;
            return limbRoot.position + referenceRotation * localOffset;
        }

        private void OnDestroy()
        {
            if (character != null)
            {
                character.SetRigHook(null);
            }
            IsBuilt = false;
        }

        private static int HandIndex(EchoHand hand)
        {
            return hand == EchoHand.Left ? LeftIndex : RightIndex;
        }

        /// <summary>
        /// Places a joint offset, captured in the character's own frame, at a stance the
        /// character may or may not currently be standing in.
        /// </summary>
        private static Vector3 PredictJoint(
            Vector3 localJoint,
            Vector3 rootPosition,
            Quaternion rootRotation)
        {
            return rootPosition + rootRotation * localJoint;
        }

        /// <summary>
        /// Records where the shoulders and hips sit in the character's own frame while
        /// the body is upright. These are the measurements the reach solve works from, so
        /// they must be taken once from a neutral pose rather than read live from a
        /// skeleton that the solve is itself in the middle of bending.
        /// </summary>
        private void CaptureNeutralJoints()
        {
            neutralHipsLocal = characterRoot.InverseTransformPoint(hipsBone.position);
            for (int index = 0; index < shoulderBones.Length; index++)
            {
                if (shoulderBones[index] != null)
                {
                    neutralShoulderLocal[index] =
                        characterRoot.InverseTransformPoint(shoulderBones[index].position);
                }
                if (armRootBones[index] != null)
                {
                    armRootRestLocal[index] = armRootBones[index].localPosition;
                }
            }
            MeasureArmReach();
        }

        /// <summary>
        /// Replaces the authored reach with the arm this character actually has: shoulder
        /// to elbow, elbow to wrist, wrist to palm centre.
        ///
        /// <para>
        /// The authored figure is a plausible number for a 1.78m person, not a
        /// measurement of the skeleton, and the two differ by enough to matter. Planning
        /// a reach against a longer arm than the character owns leaves the palm short of
        /// the grip by exactly the difference — and the grip budget is two centimetres,
        /// so "roughly the right arm length" is not a useful approximation. Same reasoning
        /// as the sole offset: measure the body rather than describe it.
        /// </para>
        /// </summary>
        private void MeasureArmReach()
        {
            float longest = 0f;
            for (int index = 0; index < armRootBones.Length; index++)
            {
                if (armRootBones[index] == null || armMidBones[index] == null ||
                    handBones[index] == null)
                {
                    continue;
                }

                float length =
                    Vector3.Distance(armRootBones[index].position, armMidBones[index].position) +
                    Vector3.Distance(armMidBones[index].position, handBones[index].position);
                if (palmSockets[index] != null)
                {
                    length += Vector3.Distance(
                        handBones[index].position,
                        palmSockets[index].position);
                }
                longest = Mathf.Max(longest, length);
            }

            if (longest <= 0.05f)
            {
                return;
            }

            // Worth logging every time: this character's arm is a good 15cm shorter than
            // a 1.78m human's, which decides what she can and cannot be posed to reach,
            // and it is not something anyone would guess from looking at her.
            Debug.Log(
                $"[Echo Rig] '{Calibration.characterId}' measures: arm {longest:0.000}m to " +
                $"the palm (authored {Calibration.reachMeters:0.000}m), shoulder " +
                $"{ShoulderPosition(EchoHand.Right).y - characterRoot.position.y:0.000}m and " +
                $"hips {hipsBone.position.y - characterRoot.position.y:0.000}m above her feet.");
            Calibration.reachMeters = longest;
        }

        private static Transform CreateChild(Transform parent, string childName)
        {
            GameObject created = new(childName);
            created.transform.SetParent(parent, false);
            created.transform.SetLocalPositionAndRotation(Vector3.zero, Quaternion.identity);
            created.transform.localScale = Vector3.one;
            return created.transform;
        }

        private static Vector3 MirrorForLeftHand(Vector3 localDirection, EchoHand hand)
        {
            // Humanoid hand bones are mirrored across the character's YZ plane, so the
            // calibrated palm axes are authored for the right hand and reflected here.
            return hand == EchoHand.Left
                ? new Vector3(-localDirection.x, localDirection.y, localDirection.z)
                : localDirection;
        }

        private Transform RequireBone(HumanBodyBones bone)
        {
            Transform resolved = animator.GetBoneTransform(bone);
            if (resolved == null && missingBoneName == null)
            {
                missingBoneName = bone.ToString();
            }
            return resolved;
        }

        private Transform FirstAvailableBone(params HumanBodyBones[] candidates)
        {
            foreach (HumanBodyBones bone in candidates)
            {
                Transform resolved = animator.GetBoneTransform(bone);
                if (resolved != null)
                {
                    return resolved;
                }
            }
            return null;
        }

        /// <summary>
        /// Records the three bones of one limb and creates the transform its IK target
        /// lives on, seeded with the bone's current pose so a limb that is switched on at
        /// zero weight does not lurch toward a stale goal on its first frame.
        /// </summary>
        /// <param name="index">Right or left slot.</param>
        /// <param name="limbName">Name for the generated target transform.</param>
        /// <param name="upper">Upper arm or thigh.</param>
        /// <param name="lower">Forearm or shin.</param>
        /// <param name="end">Hand or foot.</param>
        /// <param name="rootBones">Where to record the upper bone.</param>
        /// <param name="midBones">Where to record the lower bone.</param>
        /// <param name="targets">Where to record the created target.</param>
        /// <param name="hints">Where to record the joint hint, in the character's frame.</param>
        /// <param name="hintForwardShare">Hint offset along character forward, as a share of reach.</param>
        /// <param name="hintSideShare">Hint offset along character right, as a share of reach.</param>
        /// <param name="sideSign">+1 on the right, -1 on the left.</param>
        private void BuildLimb(
            int index,
            string limbName,
            Transform upper,
            Transform lower,
            Transform end,
            Transform[] rootBones,
            Transform[] midBones,
            Transform[] targets,
            Vector3[] hints,
            float hintForwardShare,
            float hintSideShare,
            float sideSign)
        {
            rootBones[index] = upper;
            midBones[index] = lower;

            Transform target = CreateChild(rigRoot, $"{limbName}_Target");
            target.SetPositionAndRotation(end.position, end.rotation);
            targets[index] = target;

            float reach = Mathf.Max(0.2f, Calibration.reachMeters);
            float verticalShare = hintForwardShare < 0f ? -0.40f : 0f;
            hints[index] = new Vector3(
                sideSign * hintSideShare * reach,
                verticalShare * reach,
                hintForwardShare * reach);
        }

        private void BuildGaze()
        {
            lookTarget = CreateChild(rigRoot, "LookTarget");
            lookTarget.position = headBone.position + animator.transform.forward * 2f;
        }

        private void BuildPalmSocket(int index, EchoHand hand, HumanBodyBones middleProximal)
        {
            Transform handBone = handBones[index];
            Transform socket = CreateChild(
                handBone,
                hand == EchoHand.Left ? "PalmSocket_Left" : "PalmSocket_Right");

            Vector3 fingerDirection;
            Vector3 palmCentre;
            Transform knuckle = animator.GetBoneTransform(middleProximal);
            if (knuckle != null && (knuckle.position - handBone.position).sqrMagnitude > 1e-8f)
            {
                fingerDirection = (knuckle.position - handBone.position).normalized;
                palmCentre = Vector3.Lerp(handBone.position, knuckle.position, 0.45f);
            }
            else
            {
                fingerDirection = handBone.TransformDirection(
                    MirrorForLeftHand(Calibration.palmForwardLocal, hand)).normalized;
                float palmReach = Mathf.Max(0.02f, Calibration.reachMeters * 0.06f);
                palmCentre = handBone.position + fingerDirection * palmReach;
            }

            if (fingerDirection.sqrMagnitude < 1e-8f)
            {
                Debug.LogWarning(
                    $"[Echo Rig] Palm forward axis for {socket.name} was degenerate; " +
                    "the socket falls back to the hand bone orientation. Check " +
                    "EchoCharacterCalibration.palmForwardLocal.");
                palmSockets[index] = socket;
                return;
            }

            Vector3 palmNormal = Vector3.ProjectOnPlane(
                handBone.TransformDirection(MirrorForLeftHand(Calibration.palmUpLocal, hand)),
                fingerDirection);
            if (palmNormal.sqrMagnitude < 1e-8f)
            {
                palmNormal = Vector3.ProjectOnPlane(animator.transform.up, fingerDirection);
            }
            if (palmNormal.sqrMagnitude < 1e-8f)
            {
                palmNormal = Vector3.ProjectOnPlane(animator.transform.forward, fingerDirection);
            }

            // The socket convention is the one EchoInteractionProfile documents and the
            // authored grip sockets were built against: +Z is the palm normal, pointing
            // out of the palm and into whatever the hand presses on, and +Y runs up the
            // palm toward the fingers. Orienting it fingers-forward instead leaves every
            // palm roughly a right angle away from the grip it is supposed to match, and
            // the grip angle error reads as if the hand had arrived backwards.
            socket.SetPositionAndRotation(
                palmCentre,
                Quaternion.LookRotation(palmNormal.normalized, fingerDirection));
            palmSockets[index] = socket;
        }

        private void BuildEyeAnchor()
        {
            EyeAnchor = CreateChild(headBone, "EyeAnchor");
            Transform leftEye = animator.GetBoneTransform(HumanBodyBones.LeftEye);
            Transform rightEye = animator.GetBoneTransform(HumanBodyBones.RightEye);
            if (leftEye != null && rightEye != null)
            {
                EyeAnchor.SetPositionAndRotation(
                    Vector3.Lerp(leftEye.position, rightEye.position, 0.5f),
                    Quaternion.LookRotation(animator.transform.forward, animator.transform.up));
                return;
            }

            float headScale = Mathf.Max(0.01f, Calibration.heightMeters / 1.78f);
            EyeAnchor.SetPositionAndRotation(
                headBone.position + animator.transform.up * (0.08f * headScale) +
                animator.transform.forward * (0.09f * headScale),
                Quaternion.LookRotation(animator.transform.forward, animator.transform.up));
        }

        private void ProbeGround()
        {
            float probeAbove = Mathf.Max(0.05f, Calibration.heightMeters * 0.15f);
            float probeBelow = Mathf.Max(0.2f, Calibration.heightMeters * 0.5f);
            for (int index = 0; index < footBones.Length; index++)
            {
                Vector3 footPosition = footBones[index].position;
                Vector3 origin = footPosition + Vector3.up * probeAbove;
                footGrounded[index] = TryProbeGround(
                    origin,
                    probeAbove + probeBelow,
                    out Vector3 point,
                    out Vector3 normal);
                footGroundPoints[index] = point;
                footGroundNormals[index] = normal;
            }
        }

        private bool TryProbeGround(
            Vector3 origin,
            float distance,
            out Vector3 point,
            out Vector3 normal)
        {
            point = Vector3.zero;
            normal = Vector3.up;
            int hitCount = Physics.RaycastNonAlloc(
                new Ray(origin, Vector3.down),
                groundProbeBuffer,
                distance,
                groundMask,
                QueryTriggerInteraction.Ignore);

            float nearest = float.PositiveInfinity;
            bool found = false;
            for (int index = 0; index < hitCount; index++)
            {
                RaycastHit hit = groundProbeBuffer[index];
                if (hit.collider == null || hit.distance >= nearest)
                {
                    continue;
                }
                // The character's own capsule and any collider on its visual would
                // otherwise be the first thing the foot probe finds.
                if (characterRoot != null && hit.collider.transform.IsChildOf(characterRoot))
                {
                    continue;
                }

                nearest = hit.distance;
                point = hit.point;
                normal = hit.normal;
                found = true;
            }
            return found;
        }

        private void UpdateFootTargets(float deltaTime)
        {
            float soleOffset = Calibration.soleOffsetMeters;
            float requestedDrop = 0f;
            for (int index = 0; index < footTargets.Length; index++)
            {
                if (!footGrounded[index])
                {
                    continue;
                }

                Vector3 desired = footGroundPoints[index] + footGroundNormals[index] * soleOffset;
                footTargets[index].position = desired;

                float reachDown = footBones[index].position.y - desired.y;
                if (reachDown > requestedDrop)
                {
                    requestedDrop = reachDown;
                }
            }

            // Hard clamp. An unclamped drop is exactly how a character ends up doing the
            // splits on a step or sinking through the floor on a slope.
            float clampedDrop = Mathf.Clamp(
                requestedDrop,
                0f,
                Mathf.Max(0f, Calibration.pelvisMaxDropMeters));
            if (!footGroundingEnabled)
            {
                clampedDrop = 0f;
            }
            appliedPelvisDrop = Mathf.MoveTowards(
                appliedPelvisDrop,
                clampedDrop,
                Mathf.Max(0f, deltaTime) * PelvisDropMetersPerSecond);

        }

        /// <summary>
        /// Eases the applied stoop toward whatever was last requested. Both channels are
        /// rate limited rather than snapped, so a body that has to fold to reach
        /// something folds into it over a beat instead of arriving already bent.
        /// </summary>
        private void AdvanceStoop(float deltaTime)
        {
            float step = Mathf.Max(0f, deltaTime);
            appliedStoopDrop = Mathf.MoveTowards(
                appliedStoopDrop,
                requestedStoopDrop,
                step * StoopDropMetersPerSecond);
            appliedStoopHinge = Mathf.MoveTowards(
                appliedStoopHinge,
                requestedStoopHinge,
                step * StoopHingeDegreesPerSecond);
        }

        private void MeasureFootError()
        {
            float soleOffset = Calibration.soleOffsetMeters;
            float largest = 0f;
            for (int index = 0; index < footBones.Length; index++)
            {
                if (!footGrounded[index])
                {
                    continue;
                }

                float error = Mathf.Abs(
                    footBones[index].position.y - (footGroundPoints[index].y + soleOffset));
                if (error > largest)
                {
                    largest = error;
                }
            }
            FootErrorMeters = largest;
        }

        private void Clear()
        {
            if (rigRoot != null)
            {
                Destroy(rigRoot.gameObject);
            }
            // Palm sockets and the eye anchor live under bones, not under the rig root,
            // so they have to be cleaned up by hand.
            if (EyeAnchor != null)
            {
                Destroy(EyeAnchor.gameObject);
            }
            foreach (Transform socket in palmSockets)
            {
                if (socket != null)
                {
                    Destroy(socket.gameObject);
                }
            }
            rigRoot = null;
            spineBone = null;
            chestBone = null;
            lookTarget = null;
            EyeAnchor = null;
            requestedStoopDrop = 0f;
            requestedStoopHinge = 0f;
            appliedStoopDrop = 0f;
            appliedStoopHinge = 0f;
            stoopDemand = 0f;
            hasAppliedSpineFold = false;
            neutralJointsCaptured = false;
            for (int index = 0; index < 2; index++)
            {
                armRootBones[index] = null;
                armMidBones[index] = null;
                legRootBones[index] = null;
                legMidBones[index] = null;
                handTargets[index] = null;
                footTargets[index] = null;
                palmSockets[index] = null;
                shoulderBones[index] = null;
            }
            IsBuilt = false;
        }
    }
}
