using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

internal sealed partial class Cat
{
    const int Width=210,Height=198,X0=105,Y0=139;
    readonly int w,h,samples,radius;
    readonly float[] depth;
    readonly byte[] parts;
    readonly int[] pixels,rim,integral;
    readonly Bitmap surface;
    int xMin,xMax,yMin,yMax;

    public Cat(int density)
    {
        samples=density;w=Width*samples;h=Height*samples;
        depth=new float[w*h];parts=new byte[w*h];pixels=new int[w*h];integral=new int[w*h];
        surface=new Bitmap(w,h,PixelFormat.Format32bppPArgb);
        radius=(int)Math.Round(3.15*samples);
        rim=new int[radius+1];
        for(int i=0;i<=radius;i++)rim[i]=(int)Math.Round(Math.Sqrt(radius*radius-i*i));
    }
    public void Dispose(){surface.Dispose();}
    void Clear()
    {
        Array.Clear(parts,0,parts.Length);
        Array.Clear(pixels,0,pixels.Length);
        xMin=w;yMin=h;xMax=yMax=0;
    }
    void Round(V center,double size,int part)
    {
        double y=center.Dot(Axes.Camera.up)-p.offset.y;
        if(y<size-.3 && part<Tail)
        {
            double fraction=Ease.Bound(y/size,.24,1);
            double r=size*Math.Pow(fraction,.26);
            Oval(center,Axes.Camera,r,size*fraction,r,part);
        }
        else Ball(center,(float)size,part);
    }

    // Intersect camera rays with an oriented ellipsoid. Precompute the
    // quadratic coefficients once per joint and keep only the nearest sample.
    void Oval(V center, Axes axes, double a, double b, double c, int part)
    {
        V u = axes.side * (1 / a), v = axes.up * (1 / b), q = axes.nose * (1 / c);
        float xx = (float)(u.x * u.x + v.x * v.x + q.x * q.x);
        float yy = (float)(u.y * u.y + v.y * v.y + q.y * q.y);
        float zz = (float)(u.z * u.z + v.z * v.z + q.z * q.z);
        float xy = (float)(u.x * u.y + v.x * v.y + q.x * q.y);
        float xz = (float)(u.x * u.z + v.x * v.z + q.x * q.z);
        float yz = (float)(u.y * u.z + v.y * v.z + q.y * q.z);
        Span(center, (float)Math.Max(a, Math.Max(b, c)), part,
            xx - xz * xz / zz, yy - yz * yz / zz, 2 * (xy - xz * yz / zz), -xz / zz, -yz / zz, 1 / zz);
    }
    void Ball(V center, float size, int part)
    {
        float k = size * size;
        Span(center, size, part, 1 / k, 1 / k, 0, 0, 0, k);
    }
    void Span(V center, float r, int part, float xx, float yy, float xy, float zx, float zy, float zz)
    {
        float cx = (float)((center.x + X0) * samples - .5f), cy = (float)((center.y + Y0) * samples - .5f);
        int x0 = Math.Max(radius + 1, (int)(cx - r * samples)), x1 = Math.Min(w - radius - 2, (int)(cx + r * samples));
        int y0 = Math.Max(radius + 1, (int)(cy - r * samples)), y1 = Math.Min(h - radius - 2, (int)(cy + r * samples));
        xMin = Math.Min(xMin, x0);
        xMax = Math.Max(xMax, x1);
        yMin = Math.Min(yMin, y0);
        yMax = Math.Max(yMax, y1);
        float k = 1f / samples;
        for (int y = y0; y <= y1; y++)
        {
            float dy = (y - cy) * k;
            float line = 1 - yy * dy * dy;
            float skew = dy * xy;
            float z0 = (float)center.z + dy * zy;
            int i = y * w + x0;
            for (int x = x0; x <= x1; x++, i++)
            {
                float dx = (x - cx) * k, inside = line - dx * (xx * dx + skew);
                if (inside <= 0)
                    continue;
                float z = z0 + dx * zx + (float)Math.Sqrt(inside * zz);
                if (parts[i] != 0 && z <= depth[i])
                    continue;
                parts[i] = (byte)part;
                depth[i] = z;
            }
        }
    }
    // Grow the union of all parts once, so the white keyline never cuts
    // across a shoulder, the base of the tail, or a moving front paw.
    void Outline(int color)
    {
        for (int y = yMin; y <= yMax; y++)
        {
            int row = y * w;
            for (int x = xMin; x <= xMax;)
            {
                if (parts[row + x] == 0)
                {
                    x++;
                    continue;
                }
                int lo = x;
                while (x <= xMax && parts[row + x] != 0)
                    x++;
                for (int j = -radius; j <= radius; j++)
                {
                    int d = rim[Math.Abs(j)], offset = row + j * w;
                    for (int i = offset + lo - d; i < offset + x + d; i++)
                        pixels[i] = color;
                }
            }
        }
    }

    // Round the union (in particular ears, cheeks and folded legs) at model
    // scale. Filter the coverage only, never blur a marking into another part.
    void Soften()
    {
        int d=(int)Math.Round(2.05*samples);
        int left=xMin-d-1, right=xMax+d,top=yMin-d-1,bottom=yMax+d;
        Array.Clear(integral,top*w+left,right-left+1);
        for(int y=top+1;y<=bottom;y++)
        {
            int sum=0;
            integral[y*w+left]=0;
            for(int i=y*w+left+1;i<=y*w+right;i++)
            {
                if(parts[i]!=0)sum++;
                integral[i]=sum+integral[i-w];
            }
        }
        int low=(int)(.472*(2*d+1)*(2*d+1)), up=w*(d+1), down=w*d;
        for(int y=yMin;y<=yMax;y++)
        {
            for(int i=y*w+xMin;i<=y*w+xMax;i++)
            {
                int score=integral[i+down+d]-integral[i+down-d-1]-integral[i-up+d]+integral[i-up-d-1];
                if(score<low){parts[i]=0;continue;}
                if(parts[i]!=0)continue;
                for(int n=1;n<=d;n++)
                {
                    int j=parts[i+n]!=0?i+n:parts[i+w*n]!=0?i+w*n:parts[i-n]!=0?i-n:i-w*n;
                    if(parts[j]==0)continue;
                    parts[i]=parts[j];depth[i]=depth[j];break;
                }
            }
        }
    }
    bool Crease(int a,int b)
    {
        int i=parts[a], j=parts[b];
        if(j==0 || i==j || j==Ear || i==Ear || (i>=Tail && j>=Tail))return false;
        if(i>=Leg && i<Tail && j>=Leg && j<Tail && (i-Leg)%4==(j-Leg)%4)return false;
        return depth[a]>depth[b]+4;
    }
    void Paint(Graphics g)
    {
        Soften();
        Outline(border);
        float k=1f/samples;
        int gap=Math.Max(1,(int)Math.Round(.6*samples));
        float nz=2f*k;
        for(int row=yMin;row<=yMax;row++)
        {
            double y=(row+.5)*k-Y0;
            for(int x=xMin,i=row*w+xMin;x<=xMax;x++,i++)
            {
                int id=parts[i];
                if(id==0) continue;
                float zc=depth[i];
                float zl=(parts[i-1]!=0&&Math.Abs(depth[i-1]-zc)<3.5f)?depth[i-1]:zc;
                float zr=(parts[i+1]!=0&&Math.Abs(depth[i+1]-zc)<3.5f)?depth[i+1]:zc;
                float zu=(parts[i-w]!=0&&Math.Abs(depth[i-w]-zc)<3.5f)?depth[i-w]:zc;
                float zd=(parts[i+w]!=0&&Math.Abs(depth[i+w]-zc)<3.5f)?depth[i+w]:zc;
                float dzx=zr-zl, dzy=zd-zu;
                float inv=(float)(1.0/Math.Sqrt(dzx*dzx+dzy*dzy+nz*nz));
                // Soft top-front-left studio key light (positive on crown/cheeks, negative under chin/belly).
                double shade=(.24*dzx+.62*dzy+.74*nz)*inv-.58;
                int color=Pigment(new V((x+.5)*k-X0,y,zc),id,shade);
                if(id!=Trunk && id!=Ear && (Crease(i,i+gap)||Crease(i,i-gap)||Crease(i,i+gap*w)||Crease(i,i-gap*w)))
                    color=seam;
                pixels[i]=color;
            }
        }
        var rect=new Rectangle(0,0,w,h);
        var map=surface.LockBits(rect,ImageLockMode.WriteOnly,PixelFormat.Format32bppPArgb);
        try
        {
            int start=Math.Max(0,yMin-radius-5*samples)*w;
            int end=Math.Min(h,yMax+radius+5*samples)*w;
            Marshal.Copy(pixels,start,IntPtr.Add(map.Scan0,start*4),end-start);
        }
        finally{surface.UnlockBits(map);}
        int top=Math.Max(0,(yMin-radius)/samples);
        int bottom=Math.Min(Height,(yMax+radius+samples)/samples);
        g.DrawImage(surface,new RectangleF(-X0,top-Y0,Width,bottom-top),new RectangleF(0,top*samples,w,(bottom-top)*samples),GraphicsUnit.Pixel);
    }
}
