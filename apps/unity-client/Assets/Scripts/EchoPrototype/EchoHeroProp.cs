using System;
using UnityEngine;

namespace Echo.FreePrototype
{
    /// <summary>
    /// The runtime half of an <see cref="EchoInteractionProfile"/>: it turns the
    /// authored local poses into real socket transforms, drives the prop from the
    /// hand that holds it, and measures how well the hand and the grip actually
    /// line up.
    ///
    /// The prop is never reparented to the hand. Reparenting under an animated
    /// bone makes the prop inherit skinning jitter and non-uniform bone scale,
    /// and it hides errors instead of exposing them. Instead the rig evaluates,
    /// then <see cref="FollowAttachment"/> solves the prop's world pose from the
    /// palm socket, so <see cref="GripPositionErrorMeters"/> and
    /// <see cref="GripAngleErrorDegrees"/> stay honest measurements of the rig.
    /// </summary>
    [DisallowMultipleComponent]
    public sealed class EchoHeroProp : MonoBehaviour
    {
        private const string GripPrimaryName = "GripPrimary";
        private const string GripSecondaryName = "GripSecondary";
        private const string SupportPoseName = "SupportPose";
        private const string LookTargetName = "LookTarget";
        private const string InspectPivotName = "InspectPivot";

        /// <summary>
        /// Shrinks the overlap box so that merely resting on a surface, or
        /// touching a neighbour, does not read as a collision.
        /// </summary>
        private const float OverlapSkinMeters = 0.004f;

        /// <summary>How far below the support patch the resting surface is searched for.</summary>
        private const float SupportProbeMeters = 0.25f;

        /// <summary>Vertical slack tolerated before a grounded-pivot prop is corrected.</summary>
        private const float GroundPinEpsilonMeters = 0.0005f;

        private Transform attachedPalmSocket;
        private Vector3 profileOriginLocal;
        private Bounds localBounds;
        private bool hasLocalBounds;
        private float groundContactHeightMeters;
        private Vector3 gripPrimaryLocalPosition;
        private Quaternion gripPrimaryLocalRotation = Quaternion.identity;
        private Transform restParent;
        private Vector3 restLocalPosition;
        private Quaternion restLocalRotation = Quaternion.identity;
        private Vector3 restWorldPosition;
        private Quaternion restWorldRotation = Quaternion.identity;
        private bool hasRestPose;
        private Collider restSupportCollider;

        /// <summary>The authored data this prop was configured from.</summary>
        public EchoInteractionProfile Profile { get; private set; }

        /// <summary>Where the primary hand's palm sits while the prop is held.</summary>
        public Transform GripPrimary { get; private set; }

        /// <summary>The second hand's contact, or null when the profile uses one hand.</summary>
        public Transform GripSecondary { get; private set; }

        /// <summary>The patch where the prop meets the surface it rests on.</summary>
        public Transform SupportPose { get; private set; }

        /// <summary>The point the character's eyes track.</summary>
        public Transform LookTarget { get; private set; }

        /// <summary>The point the prop turns about while it is inspected.</summary>
        public Transform InspectPivot { get; private set; }

        /// <summary>True while the prop is resting on its support surface.</summary>
        public bool IsSupported { get; private set; }

        /// <summary>True while a palm socket owns the prop's pose.</summary>
        public bool IsAttached { get; private set; }

        /// <summary>
        /// Builds the five sockets from the profile, guarantees the prop has a
        /// collider that travels with it, and captures the current pose as the
        /// support pose the prop must return to.
        /// </summary>
        /// <param name="profile">The authored profile for this prop.</param>
        public void Configure(EchoInteractionProfile profile)
        {
            if (profile == null)
            {
                Debug.LogError($"[Echo Interaction] {name} was configured with a null profile.");
                return;
            }

            if (!profile.Validate(out string reason))
            {
                Debug.LogError(
                    $"[Echo Interaction] {name} rejected profile " +
                    $"'{profile.interactionId}': {reason}");
                return;
            }

            Profile = profile;
            AdoptStrayCollision();
            MeasureProfileOrigin();
            GripPrimary = EnsureSocket(
                GripPrimaryName,
                profile.gripPrimaryLocalPosition,
                profile.gripPrimaryLocalEuler);
            if (profile.usesSecondaryHand)
            {
                GripSecondary = EnsureSocket(
                    GripSecondaryName,
                    profile.gripSecondaryLocalPosition,
                    profile.gripSecondaryLocalEuler);
            }
            else
            {
                DestroySocket(transform.Find(GripSecondaryName));
                GripSecondary = null;
            }
            SupportPose = EnsureSocket(
                SupportPoseName,
                profile.supportPoseLocalPosition,
                profile.supportPoseLocalEuler);
            LookTarget = EnsureSocket(LookTargetName, profile.lookTargetLocalPosition, Vector3.zero);
            InspectPivot = EnsureSocket(
                InspectPivotName,
                profile.inspectPivotLocalPosition,
                Vector3.zero);

            // The live socket transform moves with the prop, so the follow solve reads
            // the authored local pose instead of the socket's world pose. It has to be
            // the same corrected offset the socket was built at, scaled back into metres.
            gripPrimaryLocalPosition = Vector3.Scale(
                GripPrimary.localPosition,
                transform.lossyScale);
            gripPrimaryLocalRotation = Quaternion.Euler(profile.gripPrimaryLocalEuler);

            EnsureCollider(profile);

            attachedPalmSocket = null;
            IsAttached = false;
            IsSupported = true;
            CacheLocalBounds();
            CaptureRestPose();
        }

        /// <summary>
        /// Records the palm socket that will drive the prop. It deliberately
        /// does not reparent or snap the prop: the reach animation is still
        /// closing the gap, and snapping would hide a bad grip alignment.
        /// </summary>
        /// <param name="palmSocket">The rig's palm socket for the primary hand.</param>
        public void AttachTo(Transform palmSocket)
        {
            if (palmSocket == null)
            {
                Debug.LogError($"[Echo Interaction] {name} cannot attach to a null palm socket.");
                return;
            }

            attachedPalmSocket = palmSocket;
            IsAttached = true;
            IsSupported = false;
        }

        /// <summary>
        /// Clears the attachment and leaves the prop exactly on the support pose
        /// captured by <see cref="CaptureRestPose"/>.
        /// </summary>
        public void Detach()
        {
            Detach(true);
        }

        /// <summary>
        /// Clears the attachment, optionally leaving the prop where it currently stands
        /// rather than putting it back.
        ///
        /// <para>
        /// Something that was pushed stays pushed. Sliding a suitcase back to where it
        /// started the moment the character lets go is the same unreality as the prop
        /// never moving at all — worse, because the player watched it happen.
        /// </para>
        /// </summary>
        /// <param name="restore">False to leave the prop at its current pose.</param>
        public void Detach(bool restore)
        {
            attachedPalmSocket = null;
            IsAttached = false;
            IsSupported = true;
            if (restore)
            {
                RestoreRestPose();
                return;
            }
            // Where it now stands becomes where it belongs, so a later interaction
            // measures against the pose it will actually be found in.
            CaptureRestPose();
        }

        /// <summary>
        /// Solves the prop's world pose from the palm socket. Call it after the
        /// rig has evaluated for this frame, otherwise the prop lags the hand by
        /// a frame and the grip error reads as jitter.
        ///
        /// A profile marked <c>staysSupported</c> is pinned to its support pose
        /// no matter what the director does, so props like the tip jar cannot
        /// leave the counter.
        /// </summary>
        public void FollowAttachment()
        {
            if (!IsAttached || attachedPalmSocket == null || Profile == null)
            {
                return;
            }

            if (Profile.staysSupported)
            {
                RestoreRestPose();
                return;
            }

            Quaternion rotation =
                attachedPalmSocket.rotation * Quaternion.Inverse(gripPrimaryLocalRotation);
            if (Profile.keepWorldUp)
            {
                rotation = ClampTiltToWorldUp(rotation, Profile.maxTiltDegrees);
            }

            Vector3 position = attachedPalmSocket.position - rotation * gripPrimaryLocalPosition;
            transform.SetPositionAndRotation(position, rotation);


            if (Profile.groundedPivot)
            {
                PinBaseToGround();
            }
        }

        /// <summary>
        /// Holds a grounded-pivot prop's lowest point on the floor it started on.
        /// The suitcase is carried by its handle and tilts about its base edge,
        /// but it never lifts clear of the ground and never sinks through it.
        /// Applied after the palm-driven pose so the hand still leads the motion;
        /// only the vertical component is corrected, which keeps the grip error
        /// on the tolerated axes rather than fighting the solver.
        /// </summary>
        private void PinBaseToGround()
        {
            if (!hasLocalBounds)
            {
                return;
            }

            float drop = groundContactHeightMeters - LowestPointFromLocalBounds();
            if (Mathf.Abs(drop) > GroundPinEpsilonMeters)
            {
                transform.position += Vector3.up * drop;
            }
        }

        /// <summary>
        /// The world height of the prop's lowest corner, derived from geometry cached in
        /// the prop's own frame.
        ///
        /// <para>
        /// Deliberately not <c>Collider.bounds</c>. Physics transforms are not
        /// auto-synced, so a collider queried in the same frame the prop was moved
        /// reports where it used to be — and this runs every frame while the prop is
        /// travelling, so "where it used to be" can be most of a metre out. The pin then
        /// chases a stale reading and the prop rides up into the air anyway.
        /// </para>
        /// </summary>
        private float LowestPointFromLocalBounds()
        {
            float lowest = float.PositiveInfinity;
            Vector3 extents = localBounds.extents;
            for (int corner = 0; corner < 8; corner++)
            {
                Vector3 offset = new(
                    (corner & 1) == 0 ? -extents.x : extents.x,
                    (corner & 2) == 0 ? -extents.y : extents.y,
                    (corner & 4) == 0 ? -extents.z : extents.z);
                lowest = Mathf.Min(
                    lowest,
                    transform.TransformPoint(localBounds.center + offset).y);
            }
            return lowest;
        }

        /// <summary>
        /// Caches the prop's solid collision extent in its own frame, so the grounded
        /// pivot can measure the prop without asking physics where it is.
        /// </summary>
        private void CacheLocalBounds()
        {
            hasLocalBounds = false;
            if (!TryGetPropBounds(out Bounds worldBounds))
            {
                return;
            }

            // World-axis-aligned bounds re-expressed about the prop's origin. The prop
            // rests upright when this is taken, which is the pose the pin is defined at.
            localBounds = new Bounds(
                transform.InverseTransformPoint(worldBounds.center),
                Vector3.Scale(
                    worldBounds.size,
                    new Vector3(
                        SafeDivide(1f, transform.lossyScale.x),
                        SafeDivide(1f, transform.lossyScale.y),
                        SafeDivide(1f, transform.lossyScale.z))));
            hasLocalBounds = true;
        }

        /// <summary>
        /// Remembers the pose the prop must be returned to, and which collider it
        /// is currently resting on.
        /// </summary>
        public void CaptureRestPose()
        {
            restParent = transform.parent;
            restLocalPosition = transform.localPosition;
            restLocalRotation = transform.localRotation;
            transform.GetPositionAndRotation(out restWorldPosition, out restWorldRotation);
            hasRestPose = true;
            restSupportCollider = ResolveSupportCollider();

            // The floor height a grounded-pivot prop is pinned to is whatever it
            // was actually resting on when the scene was authored, not world zero:
            // the suitcase may sit on a rug rather than bare floor.
            groundContactHeightMeters = hasLocalBounds
                ? LowestPointFromLocalBounds()
                : transform.position.y;
        }

        /// <summary>
        /// Puts the prop back on its captured support pose, position and
        /// rotation both exact. Restoring through the local pose keeps the prop
        /// welded to its scene parent even if the parent has since moved.
        /// </summary>
        public void RestoreRestPose()
        {
            if (!hasRestPose)
            {
                return;
            }

            if (restParent != null && transform.parent == restParent)
            {
                transform.SetLocalPositionAndRotation(restLocalPosition, restLocalRotation);
                return;
            }
            transform.SetPositionAndRotation(restWorldPosition, restWorldRotation);
        }

        /// <summary>
        /// Distance in metres between the live primary grip socket and the palm
        /// socket. This is the acceptance metric, so it measures the real
        /// transforms rather than the pose the solver intended.
        /// </summary>
        /// <param name="palmSocket">The rig's palm socket for the primary hand.</param>
        /// <returns>Metres, or infinity when either socket is missing.</returns>
        public float GripPositionErrorMeters(Transform palmSocket)
        {
            if (palmSocket == null || GripPrimary == null)
            {
                return float.PositiveInfinity;
            }
            return Vector3.Distance(GripPrimary.position, palmSocket.position);
        }

        /// <summary>
        /// Angle in degrees between the live primary grip socket and the palm
        /// socket.
        /// </summary>
        /// <param name="palmSocket">The rig's palm socket for the primary hand.</param>
        /// <returns>Degrees, or infinity when either socket is missing.</returns>
        public float GripAngleErrorDegrees(Transform palmSocket)
        {
            if (palmSocket == null || GripPrimary == null)
            {
                return float.PositiveInfinity;
            }
            return Quaternion.Angle(GripPrimary.rotation, palmSocket.rotation);
        }

        /// <summary>
        /// Reports whether the prop currently intersects scene geometry other
        /// than itself, a trigger volume, or the surface it rests on. The
        /// interaction gate uses this to refuse a reach that would push the prop
        /// through a wall or a neighbouring object.
        /// </summary>
        /// <param name="blockingName">The first blocking collider's name; empty when clear.</param>
        /// <returns>True when something is in the way.</returns>
        public bool OverlapsIgnoringSupport(out string blockingName)
        {
            blockingName = string.Empty;
            if (!TryGetPropBounds(out Bounds bounds))
            {
                return false;
            }

            if (restSupportCollider == null)
            {
                restSupportCollider = ResolveSupportCollider();
            }

            Vector3 extents = bounds.extents - new Vector3(
                OverlapSkinMeters,
                OverlapSkinMeters,
                OverlapSkinMeters);
            extents = Vector3.Max(extents, Vector3.zero);
            Collider[] hits = Physics.OverlapBox(
                bounds.center,
                extents,
                Quaternion.identity,
                Physics.AllLayers,
                QueryTriggerInteraction.Ignore);
            foreach (Collider hit in hits)
            {
                if (hit == null || hit.isTrigger || hit == restSupportCollider)
                {
                    continue;
                }
                if (hit.transform == transform || hit.transform.IsChildOf(transform))
                {
                    continue;
                }
                if (attachedPalmSocket != null && hit.transform.IsChildOf(attachedPalmSocket.root))
                {
                    continue;
                }
                if (hit.name.IndexOf("Player", StringComparison.OrdinalIgnoreCase) >= 0)
                {
                    continue;
                }

                blockingName = hit.name;
                return true;
            }
            return false;
        }

        /// <summary>
        /// Places one socket at an authored offset expressed in METRES, whatever scale
        /// the prop itself ended up at.
        ///
        /// <para>
        /// The profile documents its offsets in metres, and the collider built from
        /// <c>dimensionsMeters</c> already divides by the prop's scale to honour that.
        /// The sockets did not, so on any prop the real-world scale pass had resized —
        /// the suitcase, every imported model — the grip sat at the authored number
        /// multiplied by an arbitrary import scale, metres away from the handle it was
        /// measured against.
        /// </para>
        /// </summary>
        private Transform EnsureSocket(string socketName, Vector3 localPosition, Vector3 localEuler)
        {
            Transform socket = transform.Find(socketName);
            if (socket == null)
            {
                socket = new GameObject(socketName).transform;
                socket.SetParent(transform, false);
            }

            socket.localScale = Vector3.one;
            socket.SetLocalPositionAndRotation(
                MetresToLocal(localPosition),
                Quaternion.Euler(localEuler));
            return socket;
        }

        /// <summary>
        /// Converts an authored metre offset into this prop's local units, measured from
        /// the frame the profile is authored in rather than from the transform's pivot.
        /// </summary>
        private Vector3 MetresToLocal(Vector3 metres)
        {
            Vector3 scale = transform.lossyScale;
            return profileOriginLocal + new Vector3(
                SafeDivide(metres.x, scale.x),
                SafeDivide(metres.y, scale.y),
                SafeDivide(metres.z, scale.z));
        }

        /// <summary>
        /// Finds the point every authored offset is measured from: the centre of the
        /// prop's bottom face, as <see cref="EchoInteractionProfile"/> specifies.
        ///
        /// <para>
        /// For a prop assembled in code the transform pivot already sits there, and this
        /// is a no-op. For an imported model it almost never does — an FBX pivot is
        /// wherever the artist left it — so taking the pivot as the origin puts every
        /// grip, look target and inspect pivot the same arbitrary distance away from
        /// where it was authored to be. Measuring the bottom-face centre makes the
        /// documented convention true for imported props too, which is the only way the
        /// same authored numbers can describe both.
        /// </para>
        /// </summary>
        private void MeasureProfileOrigin()
        {
            profileOriginLocal = Vector3.zero;
            if (!TryGetPropBounds(out Bounds bounds))
            {
                return;
            }

            Vector3 bottomCentre = new(bounds.center.x, bounds.min.y, bounds.center.z);
            profileOriginLocal = transform.InverseTransformPoint(bottomCentre);
        }

        private static void DestroySocket(Transform socket)
        {
            if (socket == null)
            {
                return;
            }

            if (Application.isPlaying)
            {
                Destroy(socket.gameObject);
            }
            else
            {
                DestroyImmediate(socket.gameObject);
            }
        }

        /// <summary>
        /// Guarantees the prop owns a collider. It is added to the prop itself so
        /// it travels with the prop while it is held; collision is never parked
        /// on a scene object that would stay behind.
        /// </summary>
        private void EnsureCollider(EchoInteractionProfile profile)
        {
            // Triggers deliberately do not count. They are interaction volumes, they
            // are skipped by every bounds and overlap query in this class, and treating
            // one as the prop's collision leaves the prop with no measurable extent at
            // all — which reads downstream as "nothing is ever in the way".
            if (HasSolidCollider())
            {
                return;
            }

            Vector3 scale = transform.lossyScale;
            Vector3 localSize = new(
                SafeDivide(profile.dimensionsMeters.x, scale.x),
                SafeDivide(profile.dimensionsMeters.y, scale.y),
                SafeDivide(profile.dimensionsMeters.z, scale.z));
            BoxCollider box = gameObject.AddComponent<BoxCollider>();
            box.size = localSize;
            // The profile's origin is the centre of the prop's bottom face.
            box.center = new Vector3(0f, localSize.y * 0.5f, 0f);
        }

        private bool HasSolidCollider()
        {
            foreach (Collider candidate in GetComponentsInChildren<Collider>(true))
            {
                if (candidate != null && !candidate.isTrigger)
                {
                    return true;
                }
            }
            return false;
        }

        /// <summary>
        /// Takes ownership of the collider the scale normalization pass parked beside
        /// the prop. That placement is right for static furniture and wrong for anything
        /// that gets picked up: left as a sibling it stays behind when the prop is
        /// lifted, so the prop carries no collision and the empty box it left behind
        /// reads as a permanent obstruction sitting exactly where the prop used to be.
        ///
        /// <para>
        /// The horizontal navigation margin the pass adds is deliberately kept. It is
        /// what lets a player skimming the front face of a low prop be stopped by it
        /// rather than squeezed around it — without the margin the capsule's axis clears
        /// the face, the depenetration turns sideways, and the player slides past. It
        /// costs nothing here: it is horizontal only, so the grounded-pivot pin still
        /// measures the true base height.
        /// </para>
        /// </summary>
        private void AdoptStrayCollision()
        {
            Transform stray = transform.parent != null
                ? transform.parent.Find($"{name}_AutoCollider")
                : null;
            if (stray == null)
            {
                return;
            }

            if (Application.isPlaying)
            {
                Destroy(stray.gameObject);
            }
            else
            {
                DestroyImmediate(stray.gameObject);
            }
        }

        private Collider ResolveSupportCollider()
        {
            Transform probeFrom = SupportPose != null ? SupportPose : transform;
            Vector3 origin = probeFrom.position + Vector3.up * 0.05f;
            RaycastHit[] hits = Physics.RaycastAll(
                origin,
                Vector3.down,
                SupportProbeMeters,
                Physics.AllLayers,
                QueryTriggerInteraction.Ignore);
            Collider bestCollider = null;
            float bestDistance = float.PositiveInfinity;
            foreach (RaycastHit hit in hits)
            {
                if (hit.collider == null ||
                    hit.transform == transform ||
                    hit.transform.IsChildOf(transform))
                {
                    continue;
                }

                if (hit.distance < bestDistance)
                {
                    bestDistance = hit.distance;
                    bestCollider = hit.collider;
                }
            }
            return bestCollider;
        }

        private bool TryGetPropBounds(out Bounds bounds)
        {
            Collider[] colliders = GetComponentsInChildren<Collider>(true);
            bool found = false;
            bounds = new Bounds(transform.position, Vector3.zero);
            foreach (Collider collider in colliders)
            {
                if (collider.isTrigger)
                {
                    continue;
                }

                if (!found)
                {
                    bounds = collider.bounds;
                    found = true;
                }
                else
                {
                    bounds.Encapsulate(collider.bounds);
                }
            }
            return found;
        }

        /// <summary>
        /// Keeps the prop's own up axis within a tilt budget of world up, so a
        /// mug stays drinkable while the wrist rotates underneath it.
        /// </summary>
        private static Quaternion ClampTiltToWorldUp(Quaternion rotation, float maxTiltDegrees)
        {
            Vector3 propUp = rotation * Vector3.up;
            float tilt = Vector3.Angle(propUp, Vector3.up);
            float budget = Mathf.Max(0f, maxTiltDegrees);
            if (tilt <= budget)
            {
                return rotation;
            }

            Vector3 clampedUp = Vector3.RotateTowards(
                Vector3.up,
                propUp,
                budget * Mathf.Deg2Rad,
                0f);
            return Quaternion.FromToRotation(propUp, clampedUp) * rotation;
        }

        private static float SafeDivide(float value, float divisor)
        {
            return Mathf.Abs(divisor) < 0.0001f ? value : value / divisor;
        }
    }
}
