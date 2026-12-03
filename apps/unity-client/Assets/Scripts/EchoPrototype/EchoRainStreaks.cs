using UnityEngine;

namespace Echo.FreePrototype
{
    /// <summary>
    /// Runs the rain down the bedroom window.
    ///
    /// <para>
    /// The streaks were previously static geometry on the glass, which reads as scratches
    /// rather than weather — the room's whole premise is a rain-lit evening, and the one
    /// thing that would sell it was the one thing not moving. Each streak falls at its own
    /// pace and restarts at the top, so the pane never shows a repeating row.
    /// </para>
    /// <para>
    /// Deliberately transform animation rather than a particle system or a shader: the
    /// scene is built from code with no authored assets, and this keeps the window
    /// reviewable and deterministic like everything else in the slice.
    /// </para>
    /// </summary>
    [DisallowMultipleComponent]
    public sealed class EchoRainStreaks : MonoBehaviour
    {
        private Transform[] streaks;
        private float[] speeds;
        private float bottomHeight;
        private float topHeight;

        /// <summary>
        /// Binds the runner to the pane the streaks travel down.
        /// </summary>
        /// <param name="bottom">World height a streak restarts from.</param>
        /// <param name="top">World height a streak falls from.</param>
        public void Configure(float bottom, float top)
        {
            bottomHeight = Mathf.Min(bottom, top);
            topHeight = Mathf.Max(bottom, top);

            streaks = new Transform[transform.childCount];
            speeds = new float[transform.childCount];
            for (int index = 0; index < transform.childCount; index++)
            {
                streaks[index] = transform.GetChild(index);
                // Fixed per-streak variation rather than random: the scene is built to be
                // reproducible, and a deterministic spread looks no different.
                speeds[index] = 0.55f + (index % 5) * 0.22f;

                Vector3 start = streaks[index].position;
                start.y = Mathf.Lerp(bottomHeight, topHeight, (index * 0.37f) % 1f);
                streaks[index].position = start;
            }
        }

        private void Update()
        {
            if (streaks == null)
            {
                return;
            }

            float step = Time.deltaTime;
            for (int index = 0; index < streaks.Length; index++)
            {
                Transform streak = streaks[index];
                if (streak == null)
                {
                    continue;
                }

                Vector3 position = streak.position;
                position.y -= speeds[index] * step;
                if (position.y < bottomHeight)
                {
                    position.y = topHeight;
                }
                streak.position = position;
            }
        }
    }
}
