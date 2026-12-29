using System.Runtime.InteropServices;

public enum Outcome { Success, Blocked, OutOfReach, Crushed, Dropped, Misplaced, Toppled }
public enum Phase { Approach, Close, Lift, Carry, Lower, Release, Done }

/// <summary>One pick and place. Seeded errors change where and how the object is met; the outcome follows from the mechanics alone.</summary>
public sealed class Trial
{
    public const double Travel = 0.4, LiftHeight = 0.14, PlaceTolerance = 0.03;
    const double Dt = 0.001;
    public const int Channels = 16;

    readonly Gripper g;
    readonly Item item;
    readonly Item.Pose pose;
    readonly Body body;
    readonly double mass, offsetX, offsetZ, yaw, acceleration;
    readonly List<float> frames = [];
    readonly List<float[]> patches = [];

    Contact? contact;
    double time, handY, handZ, speedY, speedZ, face, objectX, bend, ramp;
    double pullY, pullZ, pullTilt, solvedY, solvedZ, solvedTilt, anchorY, anchorZ;
    double slip, maxTilt, peakUse, use, peakKpa, minHold = double.MaxValue, area, needed, blockedAt;
    int tick;
    Phase phase, failedIn;
    bool lost;

    public Outcome Result { get; private set; }
    public byte[] Frames => MemoryMarshal.AsBytes(CollectionsMarshal.AsSpan(frames)).ToArray();
    public byte[] Patches => patches.SelectMany(p => p).Select(p => (byte)Math.Clamp(p * 255 / 200, 0, 255)).ToArray();

    public Trial(Gripper gripper, Item item, int seed)
    {
        g = gripper;
        this.item = item;
        var random = new Random(seed);
        double Spread(double half) => (random.NextDouble() * 2 - 1) * half;
        offsetX = Spread(0.0015);
        offsetZ = Spread(0.004);
        yaw = Spread(5 * Math.PI / 180);
        mass = item.Mass * (1 + Spread(0.05));
        acceleration = 4 + Spread(1.5);
        pose = item.At(yaw);
        body = new Body(pose, mass) { Tilt = item.RestTilt };
        body.Y = -body.Bottom(body.Tilt);
        body.Z = Travel / 2 + offsetZ;
        objectX = offsetX;
        face = g.Open;
        Run();
    }

    static double Ease(double t) => t <= 0 ? 0 : t >= 1 ? 1 : t * t * t * (10 + t * (6 * t - 15));
    static double EaseRate(double t) => t <= 0 || t >= 1 ? 0 : 30 * t * t * (1 - t) * (1 - t);
    static double EaseBend(double t) => t <= 0 || t >= 1 ? 0 : 60 * t * (1 - t) * (1 - 2 * t);

    void Run()
    {
        double top = body.Y + body.Top(body.Tilt);
        double grab = Math.Max(0.003, top - (g.Length - 0.006));
        double aim = Aim(grab);
        handZ = Travel / 2 + aim;

        blockedAt = Obstacle(grab, handZ - body.Z, offsetX);
        double stop = blockedAt > 0 ? blockedAt : grab, start = LiftHeight + grab;
        for (double t = 0; t < 0.7; t += Dt) { handY = start + (stop - start) * Ease(t / 0.7); Tick(false); }
        handY = stop;
        if (blockedAt > 0) { Fail(Outcome.Blocked); Wait(0.7, false); return; }

        phase = Phase.Close;
        contact = Solve();
        double closed = Math.Max(g.Closed, (contact.FaceRight + contact.FaceLeft) / 2);
        for (double t = 0; t < 0.32; t += Dt)
        {
            face = g.Open + (closed - g.Open) * Ease(t / 0.32);
            // The first pad to touch pushes the object to the middle.
            objectX = face > closed + 1e-5 ? Math.Clamp(objectX, Math.Min(0, contact.FaceLeft - face), Math.Max(0, face - contact.FaceRight)) : (contact.FaceLeft - contact.FaceRight) / 2;
            Tick(false);
        }
        face = closed;
        if (contact.Hold <= 0)
        {
            Fail(Outcome.OutOfReach);
            Move(Phase.Lift, 0.6, LiftHeight, 0);
            Wait(0.3, true);
            return;
        }
        objectX = (contact.FaceLeft - contact.FaceRight) / 2;
        area = contact.Area;
        Record(contact);
        for (double t = 0; t < 0.16; t += Dt) { ramp = t / 0.16; Tick(true); }
        ramp = 1;
        if (item.CrushKpa > 0 && peakKpa > item.CrushKpa) { Fail(Outcome.Crushed); Wait(0.7, true); return; }

        double carry = Math.Sqrt(5.7735 * Travel / acceleration);
        if (Move(Phase.Lift, 0.65, LiftHeight, 0) && Move(Phase.Carry, carry, 0, -Travel) && Move(Phase.Lower, 0.7, -LiftHeight, 0))
        {
            phase = Phase.Release;
            for (double t = 0; t < 0.12; t += Dt) { ramp = 1 - t / 0.12; Tick(true); }
            contact = null;
            double shut = face;
            for (double t = 0; t < 0.25; t += Dt) { face = shut + (g.Open - shut) * Ease(t / 0.25); Tick(true); }
            Move(Phase.Done, 0.55, LiftHeight, 0);
            Wait(0.35, true);
            double miss = Math.Abs(body.Z + Travel / 2 - offsetZ), lean = Math.Abs(body.Tilt - item.RestTilt);
            if (lean > 12 * Math.PI / 180) Fail(Outcome.Toppled, Phase.Release);
            else if (miss > PlaceTolerance) Fail(Outcome.Misplaced, Phase.Release);
        }
    }

    /// <summary>Closest place to the centre of mass that is not a receding edge, fits between the open fingers and is within their stroke.</summary>
    double Aim(double grab)
    {
        for (double d = 0; d < 0.13; d += 0.003)
            for (int sign = -1; sign <= 1; sign += 2)
                if (Suits(grab, sign * d)) return sign * d;
        return 0;
    }

    bool Suits(double grab, double z)
    {
        double c = Math.Cos(body.Tilt), s = Math.Sin(body.Tilt), width = 0;
        for (double y = grab; y <= grab + g.Length * 0.6; y += Gripper.Cell)
        {
            double wy = y - body.Y;
            if (!pose.Shape.Sample(wy * c + z * s + pose.ComY, -wy * s + z * c + pose.ComZ, 1, out double right, out _, out double slope) ||
                !pose.Shape.Sample(wy * c + z * s + pose.ComY, -wy * s + z * c + pose.ComZ, -1, out double left, out _, out _)) continue;
            if (right + left <= width) continue;
            if (Math.Abs(slope) > 0.3) return false;
            width = right + left;
        }
        return width > g.Gap - 2 * Gripper.Stroke + 0.001 && Obstacle(grab, z, 0.0015) == 0;
    }

    /// <summary>Height at which a finger descending at z from the centre of mass lands on the object, or 0 when the way is clear.</summary>
    double Obstacle(double grab, double z, double shift)
    {
        double c = Math.Cos(body.Tilt), s = Math.Sin(body.Tilt);
        for (double y = body.Y + body.Top(body.Tilt); y >= grab; y -= Gripper.Cell)
            for (int k = 0; k < g.Columns; k += 2)
            {
                double reach = g.Open - g.Pad[g.Rows / 2 * g.Columns + k], wy = y - body.Y, wz = z + g.Z[k];
                for (int side = -1; side <= 1; side += 2)
                    if (pose.Shape.Sample(wy * c + wz * s + pose.ComY, -wy * s + wz * c + pose.ComZ, side, out double e, out _, out _) && e + side * shift > reach) return y;
            }
        return 0;
    }

    Contact Solve()
    {
        solvedY = body.Y - handY;
        solvedZ = body.Z - handZ;
        solvedTilt = body.Tilt;
        return Contact.Solve(g, item, pose, solvedY, solvedZ, solvedTilt);
    }

    void Record(Contact c)
    {
        if (phase == Phase.Close) peakKpa = c.PeakKpa;
        minHold = Math.Min(minHold, c.Hold);
        patches.Add(c.Kpa);
    }

    void Fail(Outcome outcome, Phase? at = null)
    {
        if (Result != Outcome.Success) return;
        Result = outcome;
        failedIn = at ?? phase;
    }

    bool Move(Phase next, double duration, double dy, double dz)
    {
        phase = next;
        double y0 = handY, z0 = handZ;
        for (double t = Dt; t <= duration + 1e-9; t += Dt)
        {
            double u = t / duration, rate = EaseRate(u) / duration, bendRate = EaseBend(u) / (duration * duration);
            handY = y0 + dy * Ease(u);
            handZ = z0 + dz * Ease(u);
            speedY = dy * rate;
            speedZ = dz * rate;
            Demand(dy * bendRate, dz * bendRate);
            Tick(true);
            if (lost)
            {
                speedY = speedZ = 0;
                Wait(1.1, true);
                return false;
            }
        }
        speedY = speedZ = 0;
        return true;
    }

    void Wait(double duration, bool dynamic)
    {
        for (double t = 0; t < duration; t += Dt) Tick(dynamic);
    }

    /// <summary>Share of the friction limit needed to follow the planned motion.</summary>
    void Demand(double ay, double az)
    {
        if (contact is not { Hold: > 0 } || body.Grounded && phase != Phase.Lift) { use = 0; return; }
        double fy = mass * (9.81 + ay) - contact.PushY, fz = mass * az - contact.PushZ;
        double ry = body.Y - handY - contact.CentreY, rz = body.Z - handZ - contact.CentreZ;
        double twist = ry * mass * az - rz * mass * (9.81 + ay) - contact.PushTwist;
        double force = Math.Sqrt(fy * fy + fz * fz);
        use = Math.Min(3, Math.Sqrt(Math.Pow(force / contact.Hold, 2) + Math.Pow(twist / (contact.Twist + 1e-9), 2)));
        if (use > peakUse) { peakUse = use; needed = force; }
    }

    void Tick(bool dynamic)
    {
        if (dynamic) Dynamics();
        if (tick++ % 16 == 0) Frame();
        time += Dt;
    }

    void Dynamics()
    {
        if (contact is not { Hold: > 0 }) { body.Step(0, 0, 0, Dt); return; }

        double relY = body.Y - handY, relZ = body.Z - handZ;
        if (Math.Abs(relY - solvedY) + Math.Abs(relZ - solvedZ) > 0.0003 || Math.Abs(body.Tilt - solvedTilt) > 0.012)
        {
            contact = Solve();
            Record(contact);
            if (contact.Hold <= 0)
            {
                lost = true;
                use = 0;
                contact = null;
                Fail(Outcome.Dropped);
                body.Step(0, 0, 0, Dt);
                return;
            }
            face = Math.Max(g.Closed, (contact.FaceRight + contact.FaceLeft) / 2);
        }
        double hold = contact.Hold * ramp, twist = contact.Twist * ramp;
        double ry = handY + contact.CentreY - body.Y, rz = handZ + contact.CentreZ - body.Z;
        double vy = body.Vy - rz * body.Spin - speedY, vz = body.Vz + ry * body.Spin - speedZ;
        // Stiff bristles hold until the combined force and twist reach the friction limit, then slide.
        const double omega = 260;
        double k = mass * omega * omega, d = mass * omega, inertia = body.Inertia;
        double kt = inertia * omega * omega, dt = inertia * omega;
        pullY += vy * Dt;
        pullZ += vz * Dt;
        pullTilt += body.Spin * Dt;
        double fy = -k * pullY - d * vy, fz = -k * pullZ - d * vz, torque = -kt * pullTilt - dt * body.Spin;
        double q = hold <= 0 ? double.PositiveInfinity : Math.Sqrt((fy * fy + fz * fz) / (hold * hold) + torque * torque / (twist * twist + 1e-18));
        if (q > 1)
        {
            fy /= q; fz /= q; torque /= q;
            pullY = -fy / k;
            pullZ = -fz / k;
            pullTilt = -torque / kt;
        }
        if (phase is Phase.Lift or Phase.Carry or Phase.Lower && !body.Grounded)
        {
            if (anchorY == 0 && anchorZ == 0) { anchorY = relY; anchorZ = relZ; }
            slip = Math.Max(slip, Math.Sqrt(Math.Pow(relY - anchorY, 2) + Math.Pow(relZ - anchorZ, 2)));
            maxTilt = Math.Max(maxTilt, Math.Abs(body.Tilt - item.RestTilt));
        }
        fy += contact.PushY * ramp;
        fz += contact.PushZ * ramp;
        body.Step(fy, fz, torque + contact.PushTwist * ramp + ry * fz - rz * fy, Dt);
        bend = g.Force * ramp;
    }

    void Frame()
    {
        if (contact == null) bend = 0;
        frames.AddRange([(float)time, (float)phase, (float)handY, (float)handZ, (float)(face - g.Open), (float)bend,
            (float)objectX, (float)body.Y, (float)body.Z, (float)body.Tilt, (float)use, contact == null || ramp == 0 ? -1 : patches.Count - 1,
            (float)(contact?.Hold * ramp ?? 0), lost ? 1 : 0, (float)(contact?.PeakKpa * ramp ?? 0), (float)(contact?.Area * 1e6 ?? 0)]);
    }

    public double[] Summary() =>
    [
        (double)Result, (double)failedIn, time, slip * 1000, maxTilt * 180 / Math.PI, peakKpa, item.CrushKpa, area * 1e6,
        minHold == double.MaxValue ? 0 : minHold, needed, peakUse, mass * 1000, acceleration, offsetX * 1000, offsetZ * 1000, yaw,
        pose.ComY, pose.ComZ, blockedAt * 1000, Math.Abs(body.Z + Travel / 2 - offsetZ) * 1000, g.Rows, g.Columns
    ];
}
