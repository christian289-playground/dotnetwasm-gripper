using System.Runtime.InteropServices;

/// <summary>Triangle soup (x, y, z in metres) seen along x: the outermost surface on both sides of every (y, z) sample.</summary>
public sealed class Field
{
    public readonly double Y0, Z0, Step;
    public readonly int Ny, Nz;
    public readonly float[] Hi, Lo;

    public Field(ReadOnlySpan<float> tris, double step, double yaw = 0)
    {
        float c = (float)Math.Cos(yaw), s = (float)Math.Sin(yaw);
        float y0 = float.MaxValue, y1 = float.MinValue, z0 = float.MaxValue, z1 = float.MinValue;
        for (int i = 0; i < tris.Length; i += 3)
        {
            float y = tris[i + 1], z = c * tris[i + 2] - s * tris[i];
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
            if (z < z0) z0 = z;
            if (z > z1) z1 = z;
        }
        Step = step;
        // Samples sit half a cell inside the silhouette.
        Y0 = y0 + step / 2;
        Z0 = z0 + step / 2;
        Ny = Math.Max(1, (int)Math.Round((y1 - y0) / step));
        Nz = Math.Max(1, (int)Math.Round((z1 - z0) / step));
        Hi = new float[Ny * Nz];
        Lo = new float[Ny * Nz];
        Array.Fill(Hi, float.NegativeInfinity);
        Array.Fill(Lo, float.PositiveInfinity);
        float inv = (float)(1 / step), oy = (float)Y0, oz = (float)Z0;
        for (int i = 0; i < tris.Length; i += 9)
        {
            float ax = c * tris[i] + s * tris[i + 2], ay = (tris[i + 1] - oy) * inv, az = (c * tris[i + 2] - s * tris[i] - oz) * inv;
            float bx = c * tris[i + 3] + s * tris[i + 5], by = (tris[i + 4] - oy) * inv, bz = (c * tris[i + 5] - s * tris[i + 3] - oz) * inv;
            float dx = c * tris[i + 6] + s * tris[i + 8], dy = (tris[i + 7] - oy) * inv, dz = (c * tris[i + 8] - s * tris[i + 6] - oz) * inv;
            int j0 = Math.Max(0, (int)MathF.Ceiling(Math.Min(ay, Math.Min(by, dy)))), j1 = Math.Min(Ny - 1, (int)MathF.Floor(Math.Max(ay, Math.Max(by, dy))));
            int k0 = Math.Max(0, (int)MathF.Ceiling(Math.Min(az, Math.Min(bz, dz)))), k1 = Math.Min(Nz - 1, (int)MathF.Floor(Math.Max(az, Math.Max(bz, dz))));
            if (j0 > j1 || k0 > k1) continue;
            float det = (by - ay) * (dz - az) - (dy - ay) * (bz - az);
            if (MathF.Abs(det) < 1e-9f) continue;
            for (int j = j0; j <= j1; j++)
                for (int k = k0; k <= k1; k++)
                {
                    float u = ((j - ay) * (dz - az) - (dy - ay) * (k - az)) / det;
                    float v = ((by - ay) * (k - az) - (j - ay) * (bz - az)) / det;
                    if (u < -1e-4f || v < -1e-4f || u + v > 1.0001f) continue;
                    float x = ax + u * (bx - ax) + v * (dx - ax);
                    int n = j * Nz + k;
                    if (x > Hi[n]) Hi[n] = x;
                    if (x < Lo[n]) Lo[n] = x;
                }
        }
    }

    public bool Filled(int j, int k) => Hi[j * Nz + k] >= Lo[j * Nz + k];

    /// <summary>Bilinear half-width on one side (+1: +x, -1: -x) and its slopes. False outside the silhouette.</summary>
    public bool Sample(double y, double z, int side, out double e, out double ey, out double ez)
    {
        double fy = (y - Y0) / Step, fz = (z - Z0) / Step;
        e = ey = ez = 0;
        if (fy < -0.5 || fz < -0.5 || fy > Ny - 0.5 || fz > Nz - 0.5) return false;
        int j = Math.Clamp((int)fy, 0, Math.Max(0, Ny - 2)), k = Math.Clamp((int)fz, 0, Math.Max(0, Nz - 2));
        double a = Math.Clamp(fy - j, 0, 1), b = Math.Clamp(fz - k, 0, 1);
        int j1 = Math.Min(j + 1, Ny - 1), k1 = Math.Min(k + 1, Nz - 1);
        if (!Filled(j, k) || !Filled(j1, k) || !Filled(j, k1) || !Filled(j1, k1)) return false;
        e = (1 - a) * ((1 - b) * At(j, k, side) + b * At(j, k1, side)) + a * ((1 - b) * At(j1, k, side) + b * At(j1, k1, side));
        // A wide difference reads the shape, not dimples or embossing.
        ey = Slope(j, k, 1, 0, side);
        ez = Slope(j, k, 0, 1, side);
        return true;
    }

    double At(int j, int k, int side) => side > 0 ? Hi[j * Nz + k] : -Lo[j * Nz + k];

    double Slope(int j, int k, int dj, int dk, int side)
    {
        const int reach = 3;
        int lo = 0, hi = 0;
        while (lo < reach && j - (lo + 1) * dj >= 0 && k - (lo + 1) * dk >= 0 && Filled(j - (lo + 1) * dj, k - (lo + 1) * dk)) lo++;
        while (hi < reach && j + (hi + 1) * dj < Ny && k + (hi + 1) * dk < Nz && Filled(j + (hi + 1) * dj, k + (hi + 1) * dk)) hi++;
        if (lo + hi == 0) return 0;
        return Math.Clamp((At(j + hi * dj, k + hi * dk, side) - At(j - lo * dj, k - lo * dk, side)) / ((lo + hi) * Step), -1.5, 1.5);
    }

    /// <summary>Reads Sculta's binary STL (mm, Z up) as x = inward, y = up, z = width.</summary>
    public static float[] ReadStl(byte[] stl, out double volume)
    {
        int count = BitConverter.ToInt32(stl, 80);
        var tris = new float[count * 9];
        volume = 0;
        for (int i = 0; i < count; i++)
        {
            var v = MemoryMarshal.Cast<byte, float>(stl.AsSpan(84 + i * 50 + 12, 36));
            for (int p = 0; p < 3; p++)
            {
                tris[i * 9 + p * 3] = v[p * 3] * 0.001f;
                tris[i * 9 + p * 3 + 1] = v[p * 3 + 2] * 0.001f;
                tris[i * 9 + p * 3 + 2] = v[p * 3 + 1] * 0.001f;
            }
            volume += (v[0] * ((double)v[4] * v[8] - v[5] * v[7]) - v[1] * ((double)v[3] * v[8] - v[5] * v[6]) + v[2] * ((double)v[3] * v[7] - v[4] * v[6])) / 6;
        }
        volume = Math.Abs(volume) * 1e-9;
        return tris;
    }
}
