/// <summary>
/// Rubber pads pressed on the object at one relative pose. Each pad sample is a spring (elastic foundation);
/// the sum gives the normal push and the limits of friction in force and in twist.
/// </summary>
public sealed class Contact
{
    public double Normal, Area, PeakKpa, Hold, Twist, CentreY, CentreZ, PushY, PushZ, PushTwist, FaceRight, FaceLeft;
    public readonly float[] Kpa;

    Contact(int cells) => Kpa = new float[cells * 2];

    /// <param name="y">Object centre above the fingertip.</param>
    /// <param name="z">Object centre along travel, from the hand centre.</param>
    public static Contact Solve(Gripper g, Item item, Item.Pose pose, double y, double z, double tilt)
    {
        int n = g.Y.Length;
        var contact = new Contact(n);
        double c = Math.Cos(tilt), s = Math.Sin(tilt), stiff = Gripper.PadModulus / g.Thickness * Gripper.Cell * Gripper.Cell;
        Span<double> e = new double[n * 2], ey = new double[n * 2], ez = new double[n * 2];
        for (int side = 0; side < 2; side++)
            for (int i = 0; i < n; i++)
            {
                double wy = g.Y[i] - y, wz = g.Z[i] - z;
                int at = side * n + i;
                if (!pose.Shape.Sample(wy * c + wz * s + pose.ComY, -wy * s + wz * c + pose.ComZ, side == 0 ? 1 : -1, out double width, out double ly, out double lz))
                {
                    e[at] = double.NegativeInfinity;
                    continue;
                }
                // Distance at which this sample first touches, with the finger bent by the target force.
                e[at] = width + g.Pad[i] - g.Flex[i] * g.Force;
                ey[at] = ly * c - lz * s;
                ez[at] = ly * s + lz * c;
            }
        double right = Face(e[..n], stiff, g.Force), left = Face(e[n..], stiff, g.Force);
        if ((right + left) / 2 < g.Closed)
        {
            // Out of stroke before reaching the target force.
            double shift = g.Closed - (right + left) / 2;
            right += shift;
            left += shift;
        }
        contact.FaceRight = right;
        contact.FaceLeft = left;

        double mu = Math.Sqrt(g.Friction * item.Friction), my = 0, mz = 0;
        Span<double> hold = new double[n * 2];
        for (int at = 0; at < n * 2; at++)
        {
            double force = stiff * (e[at] - (at < n ? right : left));
            if (!(force > 0)) continue;
            double kpa = force / (Gripper.Cell * Gripper.Cell) / 1000;
            contact.Kpa[at] = (float)kpa;
            contact.PeakKpa = Math.Max(contact.PeakKpa, kpa);
            contact.Area += Gripper.Cell * Gripper.Cell / 2;
            contact.Normal += force / 2;
            // Rubber grips less per newton as pressure rises, so a well-matched curve pays off.
            double grip = mu / Math.Cbrt(1 + kpa / 60) * force * Math.Sqrt(1 + ey[at] * ey[at] + ez[at] * ez[at]);
            hold[at] = grip;
            contact.Hold += grip;
            my += grip * g.Y[at % n];
            mz += grip * g.Z[at % n];
            contact.PushY += force * ey[at];
            contact.PushZ += force * ez[at];
        }
        if (contact.Hold == 0) return contact;
        contact.CentreY = my /= contact.Hold;
        contact.CentreZ = mz /= contact.Hold;
        for (int at = 0; at < n * 2; at++)
        {
            if (hold[at] == 0) continue;
            double ry = g.Y[at % n] - my, rz = g.Z[at % n] - mz, force = contact.Kpa[at] * 1000 * Gripper.Cell * Gripper.Cell;
            contact.Twist += hold[at] * Math.Sqrt(ry * ry + rz * rz);
            contact.PushTwist += force * (ry * ez[at] - rz * ey[at]);
        }
        return contact;
    }

    static double Face(ReadOnlySpan<double> touch, double stiff, double target)
    {
        double hi = double.NegativeInfinity;
        foreach (double t in touch) hi = Math.Max(hi, t);
        if (double.IsNegativeInfinity(hi)) return hi;
        double lo = hi - 0.012;
        for (int i = 0; i < 18; i++)
        {
            double mid = (lo + hi) / 2, sum = 0;
            foreach (double t in touch) if (t > mid) sum += t - mid;
            if (sum * stiff > target) lo = mid; else hi = mid;
        }
        return hi;
    }
}
