using System;

// Model space: x points to the cat's left, y up, z towards the nose.
// After projection z is depth, increasing towards the viewer.
internal struct V
{
    public double x, y, z;
    public V(double x, double y, double z) { this.x=x; this.y=y; this.z=z; }
    public static readonly V X = new V(1,0,0), Y = new V(0,1,0), Z = new V(0,0,1);
    public static V operator +(V a,V b) { return new V(a.x+b.x,a.y+b.y,a.z+b.z); }
    public static V operator -(V a,V b) { return new V(a.x-b.x,a.y-b.y,a.z-b.z); }
    public static V operator *(V a,double t) { return new V(a.x*t,a.y*t,a.z*t); }
    public static V operator /(V a,double t) { return a*(1/t); }
    public double Squared { get { return x*x+y*y+z*z; } }
    public double Length { get { return Math.Sqrt(Squared); } }
    public V Unit(V fallback) { double d=Length;return d<1e-7?fallback:this/d; }
    public double Dot(V other) { return x*other.x+y*other.y+z*other.z; }
    public V Cross(V b) { return new V(y*b.z-z*b.y,z*b.x-x*b.z,x*b.y-y*b.x); }
    public V Reject(V normal) { return this-normal*Dot(normal); }
    public static V Mix(V a,V b,double t) { return a+(b-a)*t; }
    public static V Quad(V a,V b,V c,double t) { return Mix(Mix(a,b,t),Mix(b,c,t),t); }
}

// Three axes sent through one orthographic camera. Camera-space y grows down.
internal struct Axes
{
    public V side,up,nose;
    public const double Below = .374606593415912, Across = .927183854566787;
    public static readonly Axes Camera = new Axes(V.X,new V(0,-Across,Below),new V(0,Below,Across));
    public Axes(V x,V y,V z) { side=x;up=y;nose=z; }
    public V Transform(V p) { return side*p.x+up*p.y+nose*p.z; }
    public V Project(double x,double y,double z) { return side*x+up*y+nose*z; }
    public V Inverse(V p) { return new V(p.Dot(side),p.Dot(up),p.Dot(nose)); }
    public Axes Turn(double yaw,double nod,double tilt)
    {
        V dir=side*Math.Sin(yaw)+nose*Math.Cos(yaw);
        V across=side*Math.Cos(yaw)-nose*Math.Sin(yaw);
        V normal=up*Math.Cos(nod)+dir*Math.Sin(nod);
        return new Axes(across*Math.Cos(tilt)+normal*Math.Sin(tilt),
            normal*Math.Cos(tilt)-across*Math.Sin(tilt),dir*Math.Cos(nod)-up*Math.Sin(nod));
    }
}

internal static class Ease
{
    public const double Tau = Math.PI*2;
    public static double Bound(double x,double lo,double hi){return Math.Max(lo,Math.Min(x,hi));}
    public static double Limit(double x){return x<0?0:x>1?1:x;}
    public static double Mix(double a,double b,double t){return a+(b-a)*t;}
    public static double Smooth(double t){t=Limit(t);return t*t*(3-2*t);}
    public static double Ramp(double t,double a,double b){return Smooth((t-a)/(b-a));}
    public static double Window(double t,double start,double hi,double endHi,double end)
    {
        return Ramp(t,start,hi)*Ramp(t,end,endHi);
    }
    public static double Fraction(double t){return t-Math.Floor(t);}
    public static double Delta(double t){return Math.IEEERemainder(t,Tau);}
    public static double Follow(double rate,double dt){return 1-Math.Exp(-rate*dt);}
    public static double Osc(double turns){return Math.Sin(turns*Tau);}
    public static double Pulse(double t,double middle,double radius)
    {
        return Smooth(1-Math.Abs(t-middle)/radius);
    }
}

// A target pose, independent of the drawing scale and of the desktop window.
// The ankle targets remain in model space until the support/IK pass.
internal struct Posture
{
    public V offset, hips, chest, head;
    public double yaw, pitch, roll, pivot, scale, hipTilt, chestTilt;
    public V look; // turn, nod, tilt
    public V fl, fr, bl, br;
    public double curlFL,curlFR,curlBL,curlBR;
    public double earL,earR,spreadL,spreadR;
    public double tailRise,tailSide,bend,hook,ripple,wave,ground;
    public double open,gazeX,gazeY,happy,dizzy,mouth;
    public double snooze,hearts,stars,slapL,slapR,call,spinner,phase;
    public double smile,blush,spark,stretch,tiltTip;
    public V Foot(int i) { return i==0?fl:i==1?fr:i==2?bl:br; }
    public double Curl(int i) { return i==0?curlFL:i==1?curlFR:i==2?curlBL:curlBR; }
    public void Put(int i,V point)
    {
        switch(i){case 0:fl=point;break;case 1:fr=point;break;case 2:bl=point;break;default:br=point;break;}
    }
    public void Ears(double fold,double splay) { earL=earR=fold;spreadL=spreadR=splay; }
    public void Tail(double rise,double angle,double curl,double arc)
    { tailRise=rise;tailSide=angle;bend=curl;hook=arc; }
    public static Posture Stand()
    {
        var p=new Posture{hips=new V(0,28,-16.5), chest=new V(0,29.5,14), head=new V(0,53,23),
            fl=new V(10,0,17),fr=new V(-10,0,17),bl=new V(10,0,-17),br=new V(-10,0,-17),
            open=1,scale=1,ground=1,tailRise=.873,bend=.83};
        return p;
    }


    public static Posture Mix(Posture a,Posture b,double t,double tail=-1)
    {
        if(tail<0)tail=t;
        if(t>=1&&tail>=1)return b;
        if(t<=0&&tail<=0)return a;
        b.yaw=a.yaw+Ease.Delta(b.yaw-a.yaw);
        b.pitch=a.pitch+Ease.Delta(b.pitch-a.pitch);
        b.roll=a.roll+Ease.Delta(b.roll-a.roll);
        a.offset=V.Mix(a.offset,b.offset,t);
        a.hips=V.Mix(a.hips,b.hips,t);
        a.chest=V.Mix(a.chest,b.chest,t);
        a.head=V.Mix(a.head,b.head,t);
        a.look=V.Mix(a.look,b.look,t);
        a.fl=V.Mix(a.fl,b.fl,t);
        a.fr=V.Mix(a.fr,b.fr,t);
        a.bl=V.Mix(a.bl,b.bl,t);
        a.br=V.Mix(a.br,b.br,t);
        a.yaw=Ease.Mix(a.yaw,b.yaw,t);
        a.pitch=Ease.Mix(a.pitch,b.pitch,t);
        a.roll=Ease.Mix(a.roll,b.roll,t);
        a.pivot=Ease.Mix(a.pivot,b.pivot,t);
        a.scale=Ease.Mix(a.scale,b.scale,t);
        a.hipTilt=Ease.Mix(a.hipTilt,b.hipTilt,t);
        a.chestTilt=Ease.Mix(a.chestTilt,b.chestTilt,t);
        a.curlFL=Ease.Mix(a.curlFL,b.curlFL,t);
        a.curlFR=Ease.Mix(a.curlFR,b.curlFR,t);
        a.curlBL=Ease.Mix(a.curlBL,b.curlBL,t);
        a.curlBR=Ease.Mix(a.curlBR,b.curlBR,t);
        a.earL=Ease.Mix(a.earL,b.earL,t);
        a.earR=Ease.Mix(a.earR,b.earR,t);
        a.spreadL=Ease.Mix(a.spreadL,b.spreadL,t);
        a.spreadR=Ease.Mix(a.spreadR,b.spreadR,t);
        a.tailRise=Ease.Mix(a.tailRise,b.tailRise,tail);
        a.tailSide=Ease.Mix(a.tailSide,b.tailSide,tail);
        a.bend=Ease.Mix(a.bend,b.bend,tail);
        a.hook=Ease.Mix(a.hook,b.hook,tail);
        a.ripple=Ease.Mix(a.ripple,b.ripple,tail);
        a.wave=Ease.Mix(a.wave,b.wave,tail);
        a.ground=Ease.Mix(a.ground,b.ground,tail);
        a.open=Ease.Mix(a.open,b.open,t);
        a.gazeX=Ease.Mix(a.gazeX,b.gazeX,t);
        a.gazeY=Ease.Mix(a.gazeY,b.gazeY,t);
        a.happy=Ease.Mix(a.happy,b.happy,t);
        a.dizzy=Ease.Mix(a.dizzy,b.dizzy,t);
        a.mouth=Ease.Mix(a.mouth,b.mouth,t);
        a.snooze=Ease.Mix(a.snooze,b.snooze,t);
        a.hearts=Ease.Mix(a.hearts,b.hearts,t);
        a.stars=Ease.Mix(a.stars,b.stars,t);
        a.slapL=Ease.Mix(a.slapL,b.slapL,t);
        a.slapR=Ease.Mix(a.slapR,b.slapR,t);
        a.call=Ease.Mix(a.call,b.call,t);
        a.spinner=Ease.Mix(a.spinner,b.spinner,t);
        a.phase=Ease.Mix(a.phase,b.phase,t);
        a.smile=Ease.Mix(a.smile,b.smile,t);
        a.blush=Ease.Mix(a.blush,b.blush,t);
        a.spark=Ease.Mix(a.spark,b.spark,t);
        a.stretch=Ease.Mix(a.stretch,b.stretch,t);
        a.tiltTip=Ease.Mix(a.tiltTip,b.tiltTip,t);
        return a;
    }
}
