using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Threading.Tasks;

partial class DesktopCat
{
    readonly Kitten kitten = new Kitten();
    Cat model;
    int density;

    Task BeginRenderer()
    {
        return Task.FromResult(0);
    }

    void EndRenderer()
    {
        if (model != null)
        {
            model.Dispose();
            model = null;
        }
    }

    Task<Pose> Render(Input input)
    {
        float unit = scale * dpi;
        var frame = new FrameInput
        {
            time = input.time,
            dt = input.dt,
            x = input.pointer.X - area.X,
            y = input.pointer.Y - area.Y,
            width = area.Width,
            height = area.Height,
            unit = unit,
            press = input.press,
            scroll = input.scroll,
            volume = input.volume,
            grab = input.grab,
            busy = input.busy,
            reset = input.reset,
            demo = input.demo
        };

        kitten.Step(frame);

        int need = unit > 1.85f ? 3 : 2;
        if (model == null || need != density)
        {
            if (model != null)
                model.Dispose();
            model = new Cat(need);
            density = need;
        }

        int ox = (int)Math.Round(kitten.x - side * .5);
        int oy = (int)Math.Round(kitten.y - side * .7);
        float drawX = (float)(kitten.x - ox);
        float drawY = (float)(kitten.y - oy);

        using (var g = Graphics.FromImage(bitmap))
        {
            g.Clear(Color.Transparent);
            g.TranslateTransform(drawX, drawY);
            g.ScaleTransform(unit, unit);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.InterpolationMode = InterpolationMode.HighQualityBilinear;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            model.Draw(g, coat, kitten.pose, input.time);
        }

        var pose = new Pose
        {
            origin = new Point(area.X + ox, area.Y + oy),
            state = kitten.state,
            hit = kitten.hit,
            voice = kitten.voice
        };

        if (kitten.ball)
        {
            V grip = model.Grip;
            pose.ball = new PointF(drawX + (float)(grip.x * unit), drawY + (float)((grip.y + 6) * unit));
        }

        return Task.FromResult(pose);
    }
}
