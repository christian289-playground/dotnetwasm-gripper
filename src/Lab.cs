using System.Runtime.InteropServices;
using System.Runtime.InteropServices.JavaScript;

public static partial class Lab
{
    static readonly List<Item> items = [];
    static Gripper gripper = null!;
    static Trial trial = null!;

    /// <summary>Little-endian float triangles in metres: closing axis x, up y, travel z, standing on y = 0.</summary>
    [JSExport]
    public static double[] AddItem(byte[] tris, double mass, double friction, double crushKpa)
    {
        var item = new Item(MemoryMarshal.Cast<byte, float>(tris).ToArray(), mass, friction, crushKpa);
        items.Add(item);
        var pose = item.At(0);
        return [items.Count - 1, item.RestTilt, pose.ComY, pose.ComZ, -new Body(pose, mass).Bottom(item.RestTilt)];
    }

    [JSExport]
    public static double[] SetGripper(byte[] finger, byte[] pad, byte[] palm, double gapMm, double friction, double force)
    {
        gripper = new Gripper(finger, pad, palm, gapMm / 1000, friction, force);
        var g = gripper;
        return [g.Grams, g.FingerGrams, g.PadGrams, g.PalmGrams, g.TipFlex * force * 1000, Math.Max(0, (g.Gap - 2 * Gripper.Stroke) * 1000), g.Gap * 1000, g.Thickness * 1000];
    }

    [JSExport]
    public static double[] Try(int item, int seed)
    {
        trial = new Trial(gripper, items[item], seed);
        return trial.Summary();
    }

    [JSExport]
    public static byte[] Frames() => trial.Frames;

    [JSExport]
    public static byte[] Patches() => trial.Patches;

    /// <summary>Draws the objects of a round without repeats; the same round number always gives the same set.</summary>
    [JSExport]
    public static int[] Draw(int round, int count)
    {
        var order = Enumerable.Range(0, items.Count).ToArray();
        new Random(round).Shuffle(order);
        return order[..count];
    }

    [JSExport]
    public static int Seed(int round, int slot, int repeat) => round * 1009 + slot * 97 + repeat * 13 + 1;

    /// <summary>700 points for successes, up to 300 more for a light design, earned only in proportion to the successes.</summary>
    [JSExport]
    public static double[] Score(int successes, int total, double grams)
    {
        double rate = (double)successes / total, light = Math.Clamp((LightGrams.Heavy - grams) / (LightGrams.Heavy - LightGrams.Light), 0, 1);
        return [Math.Round(rate * 700), Math.Round(rate * 300 * light)];
    }

    static class LightGrams { public const double Light = 70, Heavy = 200; }
}
