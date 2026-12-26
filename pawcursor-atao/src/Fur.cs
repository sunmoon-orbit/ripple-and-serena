using System;

internal sealed partial class Cat
{
    static int RGB(int c){return c|unchecked((int)0xff000000);}
    static int Blend(int a,int b,double f)
    {
        int w=(int)(255*Ease.Limit(f)+.5);
        int r=((a>>16&255)*(255-w)+(b>>16&255)*w+127)/255;
        int g=((a>>8&255)*(255-w)+(b>>8&255)*w+127)/255;
        int v=((a&255)*(255-w)+(b&255)*w+127)/255;
        return RGB(r<<16|g<<8|v);
    }
    const int Siamese=6,Atao=7;
    static readonly int[] Furs={0x181622,0xff9d49,0xfffdf8,0xfff1d8,0xc8cfd8,0xc0906b,0xf5dfc0,0x7a7680};
    static readonly int[] Marks={0x050505,0xc15b27,0x868a94,0x322b37,0x424855,0x4d3027,0x422d32,0xfbfaf7};
    static readonly int[] Irises={0xffcc53,0xffedaf,0x55c8c5,0xe6ba50,0xc1df74,0xcfde78,0x5dcafa,0xf2b33d};
    static readonly int[] Rims={0x3d364b,0xb4520f,0x716f78,0x844b32,0x384354,0x55301f,0x825f55,0x4a4650};
    int fur,stripe,seam,iris,lid,border,pupil,muzzle,peach,apricot,shadeLo,shadeHi;
    V leftEye,rightEye,brow;
    double eyeSize;
    void Palette()
    {
        fur=RGB(Furs[coat]);stripe=RGB(Marks[coat]);
        iris=RGB(Irises[coat]);seam=RGB(Rims[coat]);
        border=RGB(coat==2?0x827c91:coat==3?0x8b695b:coat==Siamese?0x896760:0xf6f6f3);
        pupil=RGB(coat==0?0x0d0b17:coat==1?0x1d0d04:coat==Siamese?0x191422:0x241f28);
        muzzle=RGB(coat==4?0xf3f4f5:0xffda9e);
        apricot=RGB(0xf48c45);peach=RGB(0xff918b);
        shadeLo=RGB(coat==0?0x090810:coat==1?0xc96228:coat==2?0xd7d6e6:coat==3?0xd4b6a4:coat==4?0x8f9aad:coat==5?0x8d6347:0xc7a387);
        shadeHi=RGB(coat==0?0x3a3552:coat==2?0xffffff:0xfff9ee);
        lid=coat==0?iris:coat==Siamese?RGB(0xa5dbfd):RGB(0x36222b);
        eyeSize=5.32+.25*p.spark;
        double turn=p.gazeX*.12;
        double eyeY=1.94+Ease.Bound(p.gazeY,-1,1)*1.43;
        double h=Math.Sqrt(1-eyeY*eyeY/256);
        leftEye=new V(20.8*h*Math.Sin(.485+turn),eyeY,17.2*h*Math.Cos(.485+turn));
        rightEye=new V(20.8*h*Math.Sin(turn-.485),eyeY,17.2*h*Math.Cos(turn-.485));
        brow=body.Transform(back);
    }
    int Velvet(int color,double shade)
    {
        if(coat==Atao)
        {
            // Grey and white share one cat: shade each toward a deeper copy of itself.
            if(shade>0)return Blend(color,shadeHi,Ease.Limit(shade*.2));
            return Blend(color,Blend(color,RGB(0x2e2a36),.42),Ease.Limit(-shade*.5));
        }
        if(shade>0)return Blend(color,shadeHi,Ease.Limit(shade*(coat==0?.46:coat==2?0:.22)));
        return Blend(color,shadeLo,Ease.Limit(-shade*(coat==0?.18:coat==2?.30:.24)));
    }
    int Pigment(V q,int id,double shade)
    {
        if(id==Skull)return Mask(face.Inverse(q-head)/headSize,shade);
        if(id==Ear)
        {
            V t=face.Inverse(q-head)/headSize;
            int baseColor=coat==3?(t.x<0?stripe:apricot):fur;
            if(coat==Siamese)baseColor=Blend(fur,stripe,Ease.Ramp(t.y,7,19));
            if(t.y>16 && t.y<28.5 && t.z>1.7 && Math.Abs(Math.Abs(t.x)-12.4)<(28.6-t.y)*.34 && (Math.Abs(t.x)-12.4)*(Math.Abs(t.x)-12.4)+(t.y-20)*(t.y-20)*.23<13)
                return Blend(baseColor,peach,coat==0?.7:.64);
            return Velvet(baseColor,shade);
        }
        if(id>=Tail)
        {
            if(coat==Atao)return Velvet(Blend(fur,RGB(0x5f5b66),(double)(id-Tail)/Segments),shade);
            if(coat==0 || coat==2)return Velvet(fur,shade);
            double f=(double)(id-Tail)/Segments;
            if(coat==Siamese)return Velvet(Blend(RGB(0x916650),stripe,Ease.Ramp(f,0,.56)),shade);
            if(coat==3)return Velvet(f<.32?fur:f<.68?apricot:stripe,shade);
            return Velvet(f>.855 || Ease.Fraction(f*4.6+.11)<.33?stripe:fur,shade);
        }
        if(id>=Leg)
        {
            int leg=(id-Leg)%4;
            int baseColor=fur;
            if(coat==Atao)
            {
                // White front legs; grey hind legs in white socks.
                if(leg<2 || (q-paws[leg]).Squared<105)baseColor=stripe;
            }
            else if(coat==Siamese)
            {
                // Measure from the wrist in 3D, so the dark sock bends with
                // the paw instead of sliding up its leg during a swat.
                double along=(q-paws[leg]).Length;
                double w=Ease.Ramp(along,leg<2?16.5:18.8,7);
                baseColor=Blend(Blend(fur,RGB(0xa87e64),Ease.Ramp(along,23,11)),stripe,w);
            }
            else if(coat==3)
            {
                if(leg!=0)
                {
                    int color=leg==2?stripe:apricot;
                    if((q-mounts[leg]).Squared<(leg==1?76:leg==2?98:147))baseColor=color;
                }
            }
            else if(coat==1)
            {
                double t=body.up.Dot(q-paws[leg]);
                if(leg>=2 && t>5 && t<16 && Math.Abs(t-11)>2 && Math.Abs(t-11)<3.25 && Math.Abs((q-mounts[leg]).Dot(body.side))>4.5)
                    baseColor=stripe;
            }
            else if(coat>=4)
            {
                double d=(q-paws[leg]).Squared;
                if(d<105 && leg<2)baseColor=muzzle;
                else if((d>70 && d<108)||(d>167&&d<220))baseColor=stripe;
            }
            if(id>=Tip)
            {
                // Toe beans only appear when the sole of the lifted paw faces the viewer.
                double sole=-pawAxes[leg].up.z;
                if(sole>.12)
                {
                    V local=pawAxes[leg].Inverse(q-pawCenters[leg])/1.055;
                    if(local.y<-.9)
                    {
                        double mainPad=local.x*local.x/5.2+(local.z+.5)*(local.z+.5)/4.2;
                        double toeC=local.x*local.x/1.45+(local.z-3.3)*(local.z-3.3)/1.65;
                        double toeL=(local.x-2.3)*(local.x-2.3)/1.35+(local.z-2.2)*(local.z-2.2)/1.55;
                        double toeR=(local.x+2.3)*(local.x+2.3)/1.35+(local.z-2.2)*(local.z-2.2)/1.55;
                        if(mainPad<1||toeC<1||toeL<1||toeR<1)
                        {
                            int pad=coat==0?RGB(0x664e5f):coat==Siamese?RGB(0x7c4e53):RGB(0xff9ea7);
                            return Blend(Velvet(baseColor,shade),pad,Ease.Ramp(sole,.12,.45));
                        }
                    }
                }
            }
            return Velvet(baseColor,shade);
        }
        if(coat==0 || coat==2)return Velvet(fur,shade);
        V rel=q-hips;
        double u=rel.Dot(body.Transform(forward))/length;
        double high=rel.Dot(brow);
        double side=rel.Dot(body.Transform(across));
        if(coat==Atao)
        {
            // Grey back and flanks, white belly widening into a bib at the chest.
            double line=.5+5*Ease.Ramp(u,.7,1.12)+.9*Math.Sin(side*.31+u*5.5);
            return Velvet(high<line?stripe:fur,shade);
        }
        if(coat==Siamese)
        {
            double saddle=Ease.Ramp(high,-6,16)*Ease.Ramp(u,1.2,-.3);
            return Velvet(Blend(fur,RGB(0xc99f77),saddle*.68),shade);
        }
        if(coat==3)
        {
            if(u<.31+.12*Math.Sin(side*.25)&&high>-.33*side-3)return Velvet(stripe,shade);
            if(u>.42-.14*Math.Cos(high*.4)&&u<1.24&&high>.33*side-2.2)return Velvet(apricot,shade);
            if(800*(u-.19)*(u-.19)+(high+6)*(high+6)<32&&side>0)return Velvet(apricot,shade);
            return Velvet(fur,shade);
        }
        if(u>1.08)return Velvet(fur,shade);
        double whorl=(u-.03)*length;
        if(coat==4&&u<.47&&Math.Abs(side)>8)
        {
            double r=whorl*whorl+(high-1)*(high-1);
            if(r<143)return Velvet(r<19||r>58&&r<126?stripe:fur,shade);
        }
        if(coat==1)
        {
            double s=(u+.16)*4.25+.06*Math.Sin(high*.36+u*5);
            double t=Ease.Limit((high+1.5)/15);
            return Velvet(u>-.17 && u<.94 && high>-1.5 && Math.Abs(s-Math.Round(s))<.18*Math.Sqrt(t)?stripe:fur,shade);
        }
        double mark=u*(coat==4?3:4)+.09*Math.Sin(high*.25);
        return Velvet(high>-5&&Math.Abs(mark-Math.Round(mark))<.038+.16*Ease.Limit((high+5)/16)?stripe:fur,shade);
    }
    int Markings(V t)
    {
        double x=Math.Abs(t.x),y=t.y,z=t.z;
        if(coat==Siamese)
        {
            // Two ovals around the eyes taper into a single cocoa muzzle.
            // Clip by the face normal to keep the nape completely cream.
            double eye=(x-7.3)*(x-7.3)/110+(y+.25)*(y+.25)/84;
            double nose=x*x/142+(y+5)*(y+5)/114;
            double mask=Math.Min(eye,nose);
            double depth=Ease.Ramp(z,1,10);
            int warm=Blend(fur,RGB(0xb48667),depth*Ease.Ramp(mask,2.35,.72));
            return Blend(warm,stripe,depth*Ease.Ramp(mask,1.64,.36));
        }
        if(coat==Atao)
        {
            // White blaze up between the eyes, opening into a white muzzle and chin.
            if(z>2)
            {
                if(y<5.5 && y>-3.5 && x<1.1+.62*(5.5-y))return stripe;
                if(x*x/105+(y+6.8)*(y+6.8)/26<1)return stripe;
                if(y<-9)return stripe;
            }
            return fur;
        }
        if(coat==2 && z>0 && y>0)
        {
            // The heart lives in the crown's tangent plane, including both lobes.
            double u=x/7.6,v=(.75*z-.661*y)*1.25;
            if(u<1 && v>=-1.8-5.9*Math.Sqrt(4*u*(1-u)) && v<=9.2-11*u*Math.Sqrt(u))return stripe;
        }
        if(coat==3)
        {
            double offset=2.4*Math.Sin(.175*z)+.12*y;
            if(t.x<offset-1.6 && y>3.28+.01375*z*z-.27*x)return stripe;
            if(t.x>offset+.8 && y>4+.01*z*z-.35*x)return apricot;
        }
        if((coat==1||coat>=4)&&z>5.6)
        {
            if(coat>=4 && y<-2.4 && t.x*t.x/72.4+(y+7.2)*(y+7.2)/16.6<1)return muzzle;
            if(y>4.8 && (x<.17*(y-4)||Math.Abs(x-3.68-.2*y)<.17*(y-5.6)))return stripe;
            if(x>12.8 && x<20 && Math.Abs(Math.Abs(y+.18*(x-12.8)+2.4)-2)<1.04)return stripe;
        }
        return fur;
    }
    int Mask(V t,double shade)
    {
        int baseColor=Velvet(Markings(t),shade);
        if(t.z<4.5)return baseColor;
        double ax=Math.Abs(t.x);
        V eye=t.x>0?leftEye:rightEye;
        double u=(t.x-eye.x)*1.035,v=t.y-eye.y;
        double r=eyeSize;
        if(Math.Abs(u)<r+1.0 && Math.Abs(v)<r+1.0)
        {
            if(p.dizzy>.12)
            {
                double d=Math.Sqrt(u*u+v*v);
                if(d<r && Math.Cos(Math.Atan2(v,u)-d*3.05+p.phase*Ease.Tau)>.05)return lid;
            }
            else if(p.open<.19||p.happy>.67)
            {
                double k=p.happy>.5?1:-1;
                double arc=(1.15-2.1*u*u/(r*r))*k;
                if(Math.Abs(u)<r*.96&&Math.Abs(v-arc)<1.03)return lid;
            }
            else
            {
                double open=Ease.Bound(p.open*(1-.65*p.happy),.14,1.1);
                double y=v/open;
                double d=u*u+y*y;
                if(d<r*r)
                {
                    double pupilRadius=r-1.54;
                    double glow=(u+1.32)*(u+1.32)+(v-1.6)*(v-1.6);
                    if(glow<1.46*open || (u-1.37)*(u-1.37)+(v+.98)*(v+.98)<.38*open)return RGB(0xfffefc);
                    if(d>=pupilRadius*pupilRadius)return Blend(iris,RGB(0xfff7d7),Ease.Limit(-v/r)*.58);
                    return pupil;
                }
            }
        }
        if(p.mouth>.08 && ax<6 && t.y<-2)
        {
            double y=(t.y+6.75)/p.mouth;
            double m=t.x*t.x/19+y*y/16;
            if(m<1)
            {
                if(y>1.55&&Math.Abs(ax-2.25)<.58*(y-1.55))return RGB(0xfff6e6);
                return y<-.35+.12*t.x*t.x?peach:RGB(coat==0?0xa32a38:0x7c3235);
            }
        }
        if(t.y<-.8 && t.y>-9 && ax>7.7)
        {
            double d=(ax-12.65)*(ax-12.65)/17+(t.y+4.15)*(t.y+4.15)/4.5;
            if(d<1)return Blend(baseColor,RGB(0xff8c92),(.36+.46*p.blush)*(1-d*d));
        }
        if(ax<3.5 && t.y<-1.5 && t.y>-6.7)
        {
            if(t.y>-3.95 && t.y<-1.96 && ax<(t.y+4.08)*.94 && ax<1.65)
                return coat==0||coat==Siamese||coat==Atao?RGB(0xfca6a1):RGB(0xae625f);
            if(p.mouth<.13&&Math.Abs(t.y+4.1+p.smile*.58-.44*(ax-1.5)*(ax-1.5))<.48 && ax<2.94)
                return coat==0||coat==Siamese?RGB(0xf7b6a4):RGB(0x673f39);
        }
        return baseColor;
    }
}
