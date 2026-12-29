/// <summary>Everything the trial needs to know about a design, measured from the generated solids.</summary>
public sealed class Gripper
{
    public const double Stroke = 0.032, PadModulus = 1.0e6, Nylon = 1140, Rubber = 1120, NylonModulus = 1.7e9, Cell = 0.002;

    public readonly double Gap, Friction, Force, Length, Thickness, Grams, FingerGrams, PadGrams, PalmGrams;
    /// <summary>Pad samples: height above the fingertip, width position, protrusion from the finger face, deflection per newton.</summary>
    public readonly double[] Y, Z, Pad, Flex;
    public readonly int Rows, Columns;
    public readonly double TipFlex, MaxPad;

    /// <summary>Distance from the hand centre to the finger face when fully open, and after the full stroke.</summary>
    public double Open => Gap / 2 + Thickness;
    public double Closed => Open - Stroke;

    public Gripper(byte[] finger, byte[] pad, byte[] palm, double gap, double friction, double force)
    {
        Gap = gap;
        Friction = friction;
        Force = force;
        var body = new Field(Field.ReadStl(finger, out double fingerVolume), Cell);
        var face = new Field(Field.ReadStl(pad, out double padVolume), Cell);
        Field.ReadStl(palm, out double palmVolume);
        FingerGrams = 2 * fingerVolume * Nylon * 1000;
        PadGrams = 2 * padVolume * Rubber * 1000;
        PalmGrams = palmVolume * Nylon * 1000;
        Grams = FingerGrams + PadGrams + PalmGrams;
        Length = body.Y0 - Cell / 2 + body.Ny * Cell;
        Rows = face.Ny;
        Columns = face.Nz;
        Thickness = face.Hi[Rows / 2 * Columns + Columns / 2];

        int n = Rows * Columns;
        Y = new double[n];
        Z = new double[n];
        Pad = new double[n];
        Flex = new double[n];
        double load = face.Y0 + (Rows - 1) * Cell / 2;
        // Cantilever: section stiffness row by row, so windows and taper both count.
        double angle = 0, bend = 0, atLoad = 0;
        var bends = new double[body.Ny];
        for (int j = body.Ny - 1; j >= 0; j--)
        {
            double y = body.Y0 + j * Cell, inertia = 0;
            for (int k = 0; k < body.Nz; k++)
                if (body.Filled(j, k)) inertia += Math.Pow(body.Hi[j * body.Nz + k] - body.Lo[j * body.Nz + k], 3) / 12 * Cell;
            if (y > load) angle += (y - load) / (NylonModulus * Math.Max(inertia, 1e-13)) * Cell;
            bend += angle * Cell;
            bends[j] = bend;
            if (y > load) atLoad = bend;
        }
        TipFlex = bends[0];
        for (int j = 0; j < Rows; j++)
            for (int k = 0; k < Columns; k++)
            {
                int i = j * Columns + k;
                Y[i] = face.Y0 + j * Cell;
                Z[i] = face.Z0 + k * Cell;
                Pad[i] = face.Filled(j, k) ? face.Hi[i] : double.NegativeInfinity;
                // The drive closes until the target force is met; only the tilt relative to the load point remains.
                Flex[i] = bends[Math.Clamp((int)Math.Round((Y[i] - body.Y0) / Cell), 0, body.Ny - 1)] - atLoad;
                MaxPad = Math.Max(MaxPad, Pad[i]);
            }
    }
}
