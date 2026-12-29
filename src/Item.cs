/// <summary>A SimReady object: recorded mass, and geometry read from its visible mesh.</summary>
public sealed class Item
{
    const double Cell = 0.0015;
    readonly float[] tris;
    public readonly double Mass, Friction, CrushKpa;
    public double RestTilt { get; private set; }

    public Item(float[] tris, double mass, double friction, double crushKpa)
    {
        this.tris = tris;
        Mass = mass;
        Friction = friction;
        CrushKpa = crushKpa;
        // The file's pose is not always stable (the mallet stands on its head): let it settle once.
        var pose = new Pose(this, 0);
        var body = new Body(pose, Mass) { Y = pose.ComY };
        for (int i = 0; i < 1200; i++) body.Step(0, 0, 0, 0.001);
        RestTilt = Math.Abs(body.Tilt) < 0.02 ? 0 : body.Tilt;
    }

    public Pose At(double yaw) => new(this, yaw);

    /// <summary>The object turned by a yaw error, with uniform-density centre of mass, inertia and outline in the travel plane.</summary>
    public sealed class Pose
    {
        public readonly Field Shape;
        public readonly double ComY, ComZ, Gyration;
        public readonly double[] OutlineY, OutlineZ;

        public Pose(Item item, double yaw)
        {
            Shape = new Field(item.tris, Cell, yaw);
            double sum = 0, sy = 0, sz = 0, syy = 0, szz = 0;
            var points = new List<(double Y, double Z)>();
            double half = Cell / 2;
            for (int j = 0; j < Shape.Ny; j++)
            {
                int first = -1, last = -1;
                double y = Shape.Y0 + j * Cell;
                for (int k = 0; k < Shape.Nz; k++)
                {
                    if (!Shape.Filled(j, k)) continue;
                    if (first < 0) first = k;
                    last = k;
                    double z = Shape.Z0 + k * Cell, w = Shape.Hi[j * Shape.Nz + k] - Shape.Lo[j * Shape.Nz + k];
                    sum += w; sy += w * y; sz += w * z; syy += w * y * y; szz += w * z * z;
                }
                if (first < 0) continue;
                double za = Shape.Z0 + first * Cell - half, zb = Shape.Z0 + last * Cell + half;
                points.Add((y - half, za)); points.Add((y - half, zb)); points.Add((y + half, za)); points.Add((y + half, zb));
            }
            ComY = sy / sum;
            ComZ = sz / sum;
            Gyration = syy / sum + szz / sum - ComY * ComY - ComZ * ComZ;
            var hull = Hull(points);
            OutlineY = hull.Select(p => p.Y - ComY).ToArray();
            OutlineZ = hull.Select(p => p.Z - ComZ).ToArray();
        }

        static List<(double Y, double Z)> Hull(List<(double Y, double Z)> points)
        {
            points.Sort();
            var hull = new List<(double Y, double Z)>();
            for (int pass = 0; pass < 2; pass++)
            {
                int start = hull.Count;
                foreach (var p in points)
                {
                    while (hull.Count >= start + 2 && Cross(hull[^2], hull[^1], p) <= 1e-9) hull.RemoveAt(hull.Count - 1);
                    hull.Add(p);
                }
                hull.RemoveAt(hull.Count - 1);
                points.Reverse();
            }
            return hull;
        }

        static double Cross((double Y, double Z) a, (double Y, double Z) b, (double Y, double Z) c) => (b.Y - a.Y) * (c.Z - a.Z) - (b.Z - a.Z) * (c.Y - a.Y);
    }
}

/// <summary>Rigid body in the travel plane (y up, z along travel, tilt about the closing axis) above a table at y = 0.</summary>
public sealed class Body(Item.Pose pose, double mass)
{
    public double Y, Z, Tilt, Vy, Vz, Spin;
    public bool Grounded;
    public readonly double Mass = mass, Inertia = mass * pose.Gyration;

    /// <summary>Lowest outline point relative to the centre of mass.</summary>
    public double Bottom(double tilt) => Extreme(tilt, -1);
    public double Top(double tilt) => Extreme(tilt, 1);

    double Extreme(double tilt, int sign)
    {
        double c = Math.Cos(tilt), s = Math.Sin(tilt), best = double.NegativeInfinity;
        for (int i = 0; i < pose.OutlineY.Length; i++)
            best = Math.Max(best, sign * (pose.OutlineY[i] * c - pose.OutlineZ[i] * s));
        return sign * best;
    }

    public void Step(double fy, double fz, double torque, double dt)
    {
        const double omega = 220, friction = 0.5;
        double k = Mass * omega * omega / 2, damp = Mass * omega * 0.5, drag = Mass * omega * 0.4;
        double c = Math.Cos(Tilt), s = Math.Sin(Tilt);
        fy -= Mass * 9.81;
        Grounded = false;
        for (int i = 0; i < pose.OutlineY.Length; i++)
        {
            double ry = pose.OutlineY[i] * c - pose.OutlineZ[i] * s;
            if (Y + ry >= 0) continue;
            double rz = pose.OutlineY[i] * s + pose.OutlineZ[i] * c;
            double push = -k * (Y + ry) - damp * (Vy - rz * Spin);
            if (push <= 0) continue;
            double grip = Math.Clamp(-drag * (Vz + ry * Spin), -friction * push, friction * push);
            fy += push;
            fz += grip;
            torque += ry * grip - rz * push;
            Grounded = true;
        }
        Vy += fy / Mass * dt;
        Vz += fz / Mass * dt;
        Spin += torque / Inertia * dt;
        if (Grounded) Spin *= 1 - 4 * dt; // rolling loss
        Y += Vy * dt;
        Z += Vz * dt;
        Tilt += Spin * dt;
    }
}
