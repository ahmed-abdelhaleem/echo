using System.Runtime.CompilerServices;

// The play-mode suite builds characters and props the same way the bootstrap does.
// Letting it call the real scale normalization, rather than re-deriving the scale on
// its own, is what keeps the body a test measures from drifting away from the body the
// game ships — a test character left at raw Mixamo import scale is metres taller than
// the 1.78m one the calibration describes, and every reach measured against it is fiction.
[assembly: InternalsVisibleTo("Echo.FreePrototype.PlayModeTests")]
