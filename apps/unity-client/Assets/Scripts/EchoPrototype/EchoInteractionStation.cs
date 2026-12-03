using System.Collections.Generic;
using UnityEngine;

namespace Echo.FreePrototype
{
    /// <summary>
    /// The floor-level half of an interaction: where the character has to stand,
    /// and which way they have to face, before a hand can reach a hero prop.
    ///
    /// Approach directions are authored in the profile as yaw angles about world
    /// up, measured from the prop's support patch forward axis. That axis is
    /// horizontal whenever the prop is at rest, including for props that lie
    /// flat, so the same numbers work for an upright photo frame and for a phone
    /// face-up on a desk.
    /// </summary>
    [DisallowMultipleComponent]
    public sealed class EchoInteractionStation : MonoBehaviour
    {
        /// <summary>
        /// Difference between the authored support height and the floor actually found
        /// under the prop that is worth complaining about. The authored number decides
        /// where the character stands, so a stale one puts the stand point underground.
        /// </summary>
        private const float SupportHeightMismatchToleranceMeters = 0.06f;

        private EchoInteractionProfile profile;
        private Transform prop;
        private EchoHeroProp heroProp;
        private bool reportedSupportHeightMismatch;

        /// <summary>
        /// The canonical stand point: the first authored approach direction, at
        /// the profile's stand distance, on the floor plane under the prop.
        /// Falls back to this station's own position until it is configured.
        /// </summary>
        public Vector3 StandPoint
        {
            get
            {
                if (profile == null || prop == null)
                {
                    return transform.position;
                }
                return StandPointForYaw(
                    profile.approachYawDegrees[0],
                    FloorPoint(transform.position.y));
            }
        }

        /// <summary>
        /// Binds the station to a prop and its profile.
        /// </summary>
        /// <param name="interactionProfile">The authored profile for the prop.</param>
        /// <param name="propTransform">The hero prop this station serves.</param>
        public void Configure(EchoInteractionProfile interactionProfile, Transform propTransform)
        {
            if (interactionProfile == null || propTransform == null)
            {
                Debug.LogError(
                    $"[Echo Interaction] Station {name} needs both a profile and a prop.");
                return;
            }

            if (!interactionProfile.Validate(out string reason))
            {
                Debug.LogError(
                    $"[Echo Interaction] Station {name} rejected profile " +
                    $"'{interactionProfile.interactionId}': {reason}");
                return;
            }

            profile = interactionProfile;
            prop = propTransform;
            // The prop may still be waiting for its own Configure call, so the
            // support socket is looked up lazily rather than cached here.
            heroProp = propTransform.GetComponent<EchoHeroProp>();
        }

        /// <summary>
        /// Picks the stand pose the character should walk to. The approach
        /// nearest to where they already are wins, and if they are already
        /// inside that approach's tolerance cone they keep their own bearing
        /// instead of shuffling onto the exact authored angle.
        /// </summary>
        /// <param name="fromPosition">Where the character is now, in world space.</param>
        /// <param name="position">The resolved stand position on the floor plane.</param>
        /// <param name="rotation">The resolved facing, level with the floor.</param>
        /// <returns>False when the station has no usable profile or prop.</returns>
        public bool TryResolveStandPose(
            Vector3 fromPosition,
            out Vector3 position,
            out Quaternion rotation)
        {
            position = fromPosition;
            rotation = Quaternion.identity;
            if (profile == null || prop == null)
            {
                return false;
            }

            Vector3 reference = ReferenceForward();
            Vector3 floorPoint = FloorPoint(fromPosition.y);
            Vector3 toCharacter = fromPosition - floorPoint;
            toCharacter.y = 0f;

            float currentYaw = toCharacter.sqrMagnitude > 0.0001f
                ? Vector3.SignedAngle(reference, toCharacter.normalized, Vector3.up)
                : profile.approachYawDegrees[0];
            float nearestYaw = NearestApprovedYaw(currentYaw);
            float chosenYaw =
                Mathf.Abs(Mathf.DeltaAngle(nearestYaw, currentYaw)) <= profile.approachToleranceDegrees
                    ? currentYaw
                    : nearestYaw;

            position = StandPointForYaw(chosenYaw, floorPoint);
            Vector3 facing = floorPoint - position;
            facing.y = 0f;
            rotation = facing.sqrMagnitude > 0.0001f
                ? Quaternion.LookRotation(facing.normalized, Vector3.up)
                : Quaternion.identity;
            return true;
        }

        /// <summary>
        /// Every approach worth trying, nearest to the character first, and each one at a
        /// range of stand distances from the authored one outward.
        ///
        /// <para>
        /// One stand pose is not enough in a real room. The authored distance is the one
        /// that frames the prop best, but the furniture the prop rests on is frequently
        /// wider than that distance — a photograph in the middle of a nightstand cannot
        /// be reached from 42 cm away, because at 42 cm the character is standing inside
        /// the nightstand. The caller walks this list and takes the first pose that is
        /// both clear of collision and inside the arm's reach.
        /// </para>
        /// </summary>
        /// <param name="fromPosition">Where the character is now, in world space.</param>
        /// <param name="extraDistanceMeters">How far past the authored distance to search.</param>
        /// <param name="stepMeters">Spacing of the distance samples.</param>
        /// <returns>Candidate stand poses in preference order; empty when unconfigured.</returns>
        public List<(Vector3 Position, Quaternion Rotation)> EnumerateStandPoses(
            Vector3 fromPosition,
            float extraDistanceMeters = 0.6f,
            float stepMeters = 0.05f)
        {
            List<(Vector3, Quaternion)> poses = new();
            if (profile == null || prop == null)
            {
                return poses;
            }

            Vector3 floorPoint = FloorPoint(fromPosition.y);
            float step = Mathf.Max(0.01f, stepMeters);
            int samples = Mathf.Max(0, Mathf.RoundToInt(Mathf.Max(0f, extraDistanceMeters) / step));

            foreach (float yaw in YawsNearestFirst(fromPosition, floorPoint))
            {
                for (int sample = 0; sample <= samples; sample++)
                {
                    Vector3 direction =
                        Quaternion.AngleAxis(yaw, Vector3.up) * ReferenceForward();
                    Vector3 position =
                        floorPoint + direction * (profile.stationDistanceMeters + sample * step);
                    Vector3 facing = floorPoint - position;
                    facing.y = 0f;
                    Quaternion rotation = facing.sqrMagnitude > 0.0001f
                        ? Quaternion.LookRotation(facing.normalized, Vector3.up)
                        : Quaternion.identity;
                    poses.Add((position, rotation));
                }
            }
            return poses;
        }

        private List<float> YawsNearestFirst(Vector3 fromPosition, Vector3 floorPoint)
        {
            Vector3 toCharacter = fromPosition - floorPoint;
            toCharacter.y = 0f;
            float currentYaw = toCharacter.sqrMagnitude > 0.0001f
                ? Vector3.SignedAngle(ReferenceForward(), toCharacter.normalized, Vector3.up)
                : profile.approachYawDegrees[0];

            List<float> yaws = new(profile.approachYawDegrees);
            // The bearing the character already has counts as an approach in its own
            // right whenever it is inside an authored cone, so a character who walked up
            // from a legal angle is not made to shuffle onto the exact authored number.
            foreach (float authored in profile.approachYawDegrees)
            {
                if (Mathf.Abs(Mathf.DeltaAngle(authored, currentYaw)) <=
                    profile.approachToleranceDegrees)
                {
                    yaws.Insert(0, currentYaw);
                    break;
                }
            }
            yaws.Sort((first, second) =>
                Mathf.Abs(Mathf.DeltaAngle(first, currentYaw))
                    .CompareTo(Mathf.Abs(Mathf.DeltaAngle(second, currentYaw))));
            return yaws;
        }

        private float NearestApprovedYaw(float currentYaw)
        {
            float nearest = profile.approachYawDegrees[0];
            float smallestDelta = Mathf.Abs(Mathf.DeltaAngle(nearest, currentYaw));
            for (int index = 1; index < profile.approachYawDegrees.Length; index++)
            {
                float candidate = profile.approachYawDegrees[index];
                float delta = Mathf.Abs(Mathf.DeltaAngle(candidate, currentYaw));
                if (delta < smallestDelta)
                {
                    smallestDelta = delta;
                    nearest = candidate;
                }
            }
            return nearest;
        }

        private Vector3 StandPointForYaw(float yawDegrees, Vector3 floorPoint)
        {
            Vector3 direction = Quaternion.AngleAxis(yawDegrees, Vector3.up) * ReferenceForward();
            return floorPoint + direction * profile.stationDistanceMeters;
        }

        /// <summary>
        /// The prop's position dropped onto the plane the character stands on.
        ///
        /// <para>
        /// That plane is taken from the character herself rather than from the authored
        /// <see cref="EchoInteractionProfile.stationHeightMeters"/>. The authored number
        /// says how high the prop's support is, and it goes stale the moment anyone
        /// nudges the prop or rescales the furniture under it — after which the stand
        /// point lands above or below the real floor and every distance measured to it,
        /// reach included, is measured on a slant. Probing downward is no better here:
        /// the bedroom's floor is a renderer with no collider, so a probe finds the
        /// nightstand the prop is sitting on and calls its surface the ground.
        /// </para>
        /// <para>
        /// The authored value is still checked against reality and reported once when the
        /// two disagree, so it gets corrected instead of quietly drifting.
        /// </para>
        /// </summary>
        /// <param name="standPlaneHeight">World height of the floor the character is on.</param>
        private Vector3 FloorPoint(float standPlaneHeight)
        {
            Vector3 floorPoint = prop.position;
            float measuredSupportHeight = floorPoint.y - standPlaneHeight;
            if (!reportedSupportHeightMismatch &&
                Mathf.Abs(measuredSupportHeight - profile.stationHeightMeters) >
                    SupportHeightMismatchToleranceMeters)
            {
                reportedSupportHeightMismatch = true;
                Debug.LogWarning(
                    $"[Echo Interaction] '{profile.interactionId}' authors " +
                    $"stationHeightMeters {profile.stationHeightMeters:0.00}m but its support " +
                    $"actually stands {measuredSupportHeight:0.00}m above the floor the " +
                    "character is on. The measured height is used; update the profile so the " +
                    "authored number stops lying.");
            }

            floorPoint.y = standPlaneHeight;
            return floorPoint;
        }

        private Vector3 ReferenceForward()
        {
            Transform source = heroProp != null && heroProp.SupportPose != null
                ? heroProp.SupportPose
                : prop;
            Vector3 forward = source.forward;
            forward.y = 0f;
            if (forward.sqrMagnitude < 0.0001f)
            {
                // The support patch points straight up or down, which happens
                // when a prop rests on the face its forward axis belongs to.
                forward = source.up;
                forward.y = 0f;
            }
            if (forward.sqrMagnitude < 0.0001f)
            {
                forward = Vector3.forward;
            }
            return forward.normalized;
        }
    }
}
