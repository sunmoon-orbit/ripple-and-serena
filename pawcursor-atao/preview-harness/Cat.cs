using System;
using System.Drawing;
using System.Drawing.Drawing2D;

// Joint targets, inverse kinematics and a continuous, rotating 3D silhouette.
// All dimensions are in model units. Projected joints carry depth as well as xy.
internal sealed partial class Cat : IDisposable
{
    const int Trunk=1, Skull=2, Ear=3, Leg=4, Tip=8, Tail=16;
    const int Segments=26;
    readonly V[] paws=new V[4], knees=new V[4], tail=new V[Segments+1];
    readonly V[] mounts=new V[4], pawCenters=new V[4];
    readonly Axes[] pawAxes=new Axes[4];
    V center,hips,chest,head,spine,forward,across,back;
    double length,stand,squish,wide,headSize,beat;
    Axes body,face;
    Posture p;
    int coat;
    public V Grip { get { return (paws[0]+paws[1])*.5; } }

    V Place(V q)
    {
        return center+body.Project(q.x*wide,(q.y-p.pivot)*squish,q.z*wide);
    }
    void Solve()
    {
        squish=Ease.Bound(p.scale,.68,1.32);
        wide=1/Math.Sqrt(squish);
        body=Axes.Camera.Turn(p.yaw,p.pitch,p.roll);
        center=Axes.Camera.Transform(p.offset+V.Y*p.pivot);
        hips=Place(p.hips);chest=Place(p.chest);
        double lift=Math.Max(0,8+p.offset.y-Math.Min(hips.Dot(Axes.Camera.up),chest.Dot(Axes.Camera.up)));
        center+=Axes.Camera.up*lift;hips+=Axes.Camera.up*lift;chest+=Axes.Camera.up*lift;
        V d=p.chest-p.hips;
        length=Math.Max(1,d.Length);
        forward=d.Unit(V.Z);
        stand=Ease.Ramp(forward.y,.08,.84);
        V flat=new V(d.x,0,Math.Max(d.z,10+5*stand)).Unit(V.Z);
        across=V.Y.Cross(flat);
        back=forward.Cross(across).Unit(V.Y);
        spine=V.Mix(p.hips,p.chest,.5)+back*Ease.Bound(1.2+.13*(29-length),-.8,3.2);
        face=body.Turn(p.look.x,p.look.y,p.look.z);
        headSize=1.045+.013*p.spark;
        head=Place(V.Mix(p.chest,p.head,.85));
        // The chin can brush the floor, but should never fold through it.
        double y=head.Dot(Axes.Camera.up)-p.offset.y;
        double right=face.side.Dot(Axes.Camera.up)*20.8, nose=face.nose.Dot(Axes.Camera.up)*17.2;
        double brow=face.up.Dot(Axes.Camera.up)*16;
        double bottom=Math.Sqrt(right*right+nose*nose+brow*brow)*headSize;
        if(y<bottom)head+=Axes.Camera.up*(bottom-y);
        for(int i=0;i<4;i++) SolveLeg(i,flat);
        SolveTail(flat);
    }
    void SolveLeg(int i,V flat)
    {
        bool front=i<2;
        double sign=(i%2==0?1:-1),twist=front?p.chestTilt:p.hipTilt;
        double width=sign*(front?8.6:9.2+2*stand);
        double drop=front?5+stand:5-4*stand;
        V joint=(front?p.chest:p.hips)+flat*(front?1+9.5*stand:2.5*stand)
            +across*(width*Math.Cos(twist)+drop*Math.Sin(twist))
            +V.Y*(width*Math.Sin(twist)-drop*Math.Cos(twist));
        V target=p.Foot(i)+V.Y*4.6;
        V ray=target-joint;
        V axis=ray.Unit(V.Y*(-1));
        double reach=ray.Length;
        double bone=(front?10.5:11.5);
        // Keep the elbow on its anatomical side as the wrist changes direction.
        double horizontal=axis.Dot(across);
        V bend=(flat*(front?-1:1)+across*(sign*.29)+V.Y*((front?-1:1)*.75*horizontal*horizontal))
            .Reject(axis).Unit(across*sign);
        double extension=Ease.Bound(reach/(bone*1.97),1,1.8);
        double radius=bone*extension;
        double flex=Math.Sqrt(Math.Max(.01,radius*radius-.25*reach*reach));
        mounts[i]=Place(joint);
        knees[i]=Place((joint+target)*.5+bend*flex);
        paws[i]=Place(target);
    }
    void SolveTail(V flat)
    {
        // Parallel-transport a small local frame along the tail. This lets the
        // tip curl independently while the root is carried along by the hips.
        double heading=p.tailSide, rise=p.tailRise;
        V course=across*Math.Sin(heading)-flat*Math.Cos(heading);
        V right=across*Math.Cos(heading)+flat*Math.Sin(heading);
        V aim=course*Math.Cos(rise)+V.Y*Math.Sin(rise);
        V up=V.Y*Math.Cos(rise)-course*Math.Sin(rise);
        V root=p.hips-flat*(3+7*stand)-forward*(9+stand)+back*(3*(1-stand));
        V point=Place(root);
        double floor=4.55+p.offset.y;
        double altitude=point.Dot(Axes.Camera.up);
        point+=Axes.Camera.up*(p.ground*Math.Max(0,floor-altitude));
        tail[0]=point;
        double step=52.0/Segments;
        V flatMotion=body.Transform(aim).Reject(Axes.Camera.up).Unit(body.nose*(-1));
        for(int j=1;j<=Segments;j++)
        {
            double u=(j-.5)/Segments;
            double upRate=p.bend/Segments;
            double turn=(p.hook+3.5*p.ripple*Math.Cos(p.wave-u*3.6)+p.tiltTip*u*u*3)/Segments;
            V next=aim+up*upRate+right*turn;
            next=next.Unit(aim);
            V move=body.Transform(V.Mix(aim,next,1.55).Unit(aim));
            double v=move.Dot(Axes.Camera.up);
            double height=point.Dot(Axes.Camera.up);
            double minY=p.offset.y+4.55-2.75*Math.Pow(u,.9);
            if(p.ground>0 && height+v*step<minY)
            {
                // Glide along the floor without shortening or kinking the tail.
                double dy=Ease.Bound((minY-height)/step,-1,1);
                V plane=move.Reject(Axes.Camera.up).Unit(flatMotion);
                if(plane.Dot(flatMotion)<0)plane=flatMotion;
                move=V.Mix(move,plane*Math.Sqrt(Math.Max(0,1-dy*dy))+Axes.Camera.up*dy,p.ground);
                next=body.Inverse(move).Unit(aim);
            }
            flatMotion=move.Reject(Axes.Camera.up).Unit(flatMotion);
            point+=move*step;
            tail[j]=point;
            right=right.Reject(next).Unit(right);
            up=right.Cross(next).Unit(up);
            aim=next;
        }
    }
    void Spine()
    {
        double width=Ease.Bound(Math.Pow(29/length,.25),.93,1.13);
        double ha=(14.75+4.2*stand)*width,waist=(14.55+4.55*stand)*width,shoulder=(14.65+1.75*stand)*width;
        V ctrl=Place(spine*2-(p.hips+p.chest)*.5);
        for(int i=0;i<=14;i++)
        {
            double t=i/14.0;
            double r=Ease.Mix(Ease.Mix(ha,waist,t),Ease.Mix(waist,shoulder,t),t);
            Round(V.Quad(hips,ctrl,chest,t),r,Trunk);
        }
        V neck=V.Mix(chest,head,.42)+body.Transform(forward)*3;
        for(int i=1;i<9;i++)
        {
            double t=i/9.0;
            Round(V.Quad(chest,neck,head,t),Ease.Mix(shoulder,11+1.6*stand,Math.Sqrt(t)),Trunk);
        }
    }
    void DrawLeg(int i)
    {
        bool front=i<2;
        V a=V.Mix(mounts[i],front?chest:hips,.21),b=paws[i];
        V hinge=V.Mix(a,b,.5)+(knees[i]-V.Mix(a,b,.5))*1.68;
        double thigh=front?10.5:11.8+1.5*stand;
        double elbow=front?7.45:8.55+1.1*stand;
        int steps=Math.Max(9,(int)((b-a).Length*.5));
        for(int j=0;j<=steps;j++)
        {
            double t=(double)j/steps;
            double r=Ease.Mix(Ease.Mix(thigh,elbow,t),Ease.Mix(elbow,5.1,t),t);
            Round(V.Quad(a,hinge,b,t),r,Leg+i);
        }
        V path=(b-knees[i]).Unit(body.nose);
        V ahead=body.Transform(across.Cross(V.Y));
        V dir=V.Mix(ahead,(path+ahead*(front?.92:0)).Unit(ahead),Ease.Ramp(p.Foot(i).y,4,16)*.85);
        dir=V.Mix(dir,body.up*(-1)-body.nose*.25,p.Curl(i)*.82).Unit(ahead);
        V x=body.up.Cross(dir).Unit(body.side);
        V y=dir.Cross(x).Unit(body.up);
        const double radius=1.055;
        V pawCenter=b+dir*1.8-body.up*.2;
        Axes pawFrame=new Axes(x,y,dir);
        pawCenters[i]=pawCenter;
        pawAxes[i]=pawFrame;
        Oval(pawCenter,pawFrame,5.2*radius,4.5*radius,7.0*radius,Tip+i);
    }
    void Ears(int sign)
    {
        double fold=sign==1?p.earL:p.earR;
        double outwards=sign==1?p.spreadL:p.spreadR;
        double size=headSize*.965;
        for(int n=0;n<=20;n++)
        {
            double u=n/20.0;
            double height=19.65-27.8*u, hinge=Math.Max(height,0);
            double fan=1-Math.Pow(1-u,1.72);
            double radius=size*(1.16+8.6*Math.Pow(fan,.86));
            double x=12.25-fan*1.1+hinge*Math.Sin(outwards);
            double y=12.8+height+hinge*(Math.Cos(outwards)*Math.Cos(fold)-1);
            double z=-1.5-hinge*Math.Sin(fold);
            V origin=head+face.Project(x*sign,y,z)*size;
            Oval(origin,face.Turn(0,-fold,-outwards*sign),radius,1.4+fan*2.2,1.45+8.55*fan,Ear);
        }
    }
    void Build()
    {
        for(int i=0;i<=Segments;i++)
            Round(tail[i],4.55-2.72*Math.Pow((double)i/Segments,.9),Tail+i);
        Spine();
        for(int leg=0;leg<4;leg++)DrawLeg(leg);
        double sit=Ease.Ramp(p.hips.y,18,14)*Ease.Ramp(Math.Abs(p.roll),.6,.15);
        if(sit>0)
        {
            // The haunches spread under the cat's weight. Join the planted
            // paws with a low belly, keeping each leg free as soon as it lifts.
            for(int i=0;i<4;i++)
            {
                double press=sit*Ease.Ramp(p.Foot(i).y,14,1);
                if(press<.04)continue;
                for(int j=i+1;j<4;j++)
                {
                    if(p.Foot(j).y>4)continue;
                    for(int k=1;k<=5;k++)
                        Round(V.Mix(paws[i],paws[j],k/6.0)-V.Z*9,6.9*press,Trunk);
                }
                if(i<2&&stand>.05)
                    for(int k=1;k<=6;k++)
                        Round(V.Mix(paws[i],chest,k/7.0)-V.Z*8,press*stand*(7+.79*k),Trunk);
            }
        }
        Oval(head,face,20.8*headSize,16*headSize,17.2*headSize,Skull);
        Ears(-1);Ears(1);
    }
    public void Draw(Graphics g,int id,Posture pose,double clock)
    {
        p=pose;
        coat=id;beat=clock;
        Clear();
        Solve();
        Palette();
        Build();
        if(g!=null)Shadow(g);
        Paint(g);
        if(g!=null)Accents(g);
    }
}
