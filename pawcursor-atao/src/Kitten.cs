using System;

// Desktop-independent input. x and y are pixels relative to the virtual
// desktop. The motion integrator converts to the ground plane exactly once.
internal struct FrameInput
{
    public double time,dt,x,y,width,height,unit;
    public int press,scroll,volume;
    public bool grab,busy,reset;
    public string demo;
}

internal sealed partial class Kitten
{
    public readonly Pursuit path=new Pursuit();
    readonly Footwork feet=new Footwork();
    readonly ShakeDetector shakes=new ShakeDetector();

    public Posture pose;
    public string state;
    public int hit;
    public bool voice,ball;
    public double x,y;

    Posture body,previous;
    V restAnchor,centerOfPlay;
    double rest,age,blend,stride,fast,slow,look,blink,pause,lookX,lookY;
    double busyAge,hold,heldTime,releaseTime,quietWheel,rollSpeed,rollPhase,step;
    double swatTime,tapDelay,calling=-1,queued,volume,stillTime;
    double earSpring,earVel,prevSpeed;
    int paw,pending,wheelSign;
    string action,manual;
    double duration;
    bool initialized,standing,fastWake;

    public void Reset(V point,V pixels,double time)
    {
        path.Reset(point);
        restAnchor=point;
        shakes.Clear(pixels,time);
        feet.Reset();
        action=state="idle";
        manual="";
        rest=age=stride=fast=slow=look=blink=pause=lookX=lookY=0;
        busyAge=hold=heldTime=releaseTime=quietWheel=rollSpeed=rollPhase=step=0;
        swatTime=tapDelay=queued=volume=duration=stillTime=0;calling=-1;
        earSpring=earVel=prevSpeed=0;
        paw=pending=0;
        blend=1;
        standing=fastWake=ball=voice=false;
        previous=pose=body=Moves.Idle(0);
        initialized=true;
    }

    void Change(string next,double seconds)
    {
        if(action==next)return;
        previous=body;
        action=next;age=0;blend=seconds;
        if(next=="walk"||next=="run")stride=feet.AlignStride(next=="run",body);
        if(next=="roll")rollPhase=rollSpeed=quietWheel=0;
        if(next=="wake"||next=="roll"||next=="purr360"||next=="spinFall")
            feet.Reset();
    }

    static int PawKey(string name)
    {
        return name=="pawLeft"?1:name=="pawRight"?2:name=="pawBoth"?3:0;
    }

    void Demo(ref FrameInput f,V point)
    {
        string name=f.demo;
        if(string.IsNullOrEmpty(name))return;
        manual="";
        int hand=PawKey(name);
        if(hand!=0){f.press=hand;return;}
        if(name=="meow"){f.volume=1;return;}
        if(name=="roll"){f.scroll=120;return;}
        if(name=="purr360"||name=="spinFall")
        {
            centerOfPlay=point;
            Change(name,.12);
            age=0;
            path.pivoting=false;
            return;
        }
        manual=name;
        duration=name=="wake"?2.8:name=="wash"?2.45:name=="knead"?2.65:
            name=="lieDown"?2.1:name=="sleep"?4.3:name=="stretch"?2.4:3;
        fastWake=false;
        Change(name=="stretch"?"idle":name,name=="sit"?.34:.18);
        age=0;
    }

    void TrackGait(double dt)
    {
        bool run=action=="run",walking=action=="walk";
        double speed=path.curb;
        fast=speed>183?fast+dt:0;
        slow=speed<9?slow+dt:0;
        if(speed>185 && fast>=.075*(1-Ease.Ramp(speed,190,290)))Change("run",.115);
        else if((run&&speed<130)||(!run&&!walking&&speed>19)||path.pivoting)Change("walk",.13);
        else if(!run&&(!walking||slow>.05))Change("idle",.18);
    }
    Posture Gait(double dt,bool run)
    {
        bool demo=manual=="walk"||manual=="run";
        double length=run?100:40;
        double target=length*(run?2.9:2.4);
        double stretch=demo?1:Ease.Bound(path.speed/target,1,1.32+.48*Math.Pow(Math.Sin(path.yaw),4));
        double v=path.travel.Dot(Pursuit.Forward(path.yaw));
        double rate=demo?target/length:v/(length*stretch);
        if(run)rate=Ease.Bound(rate,1.6,4.6);
        else rate=Ease.Bound(rate,-3.5,3.5);
        stride=Ease.Fraction(stride+dt*rate);
        return Moves.Stride(run,stride,length*stretch);
    }

    void Tap(int button,double dt)
    {
        hit=0;
        tapDelay+=dt;
        if(button!=0)
        {
            if(paw==0||swatTime>.68)
            {
                paw=button;pending=0;swatTime=0;
            }
            else if(swatTime<.14 && (button|paw)==3)
                paw=3;
            else pending=button;
            tapDelay=0;
        }
        if(paw==0)return;
        double old=swatTime;
        swatTime+=dt/(paw==3?.52:.42)*(swatTime>=.4?1.25:1)*(pending!=0?1.7:1);
        if(old<.4 && swatTime>=.4)hit=paw;
        if(swatTime>=1||pending!=0&&swatTime>.72)
        {
            paw=pending;pending=0;swatTime=0;
        }
    }

    void Strike(ref Posture p,V point,double weight)
    {
        Moves.Swat(ref p,paw,swatTime,path.yaw,weight);
        V forward=Pursuit.Forward(path.yaw+p.yaw);
        V side=Pursuit.Right(path.yaw+p.yaw);
        V offset=point-path.center-forward*40-side*(paw==3?0:paw==1?5:-5);
        offset*=Math.Min(1,26/Math.Max(.1,offset.Length))*Ease.Window(swatTime,.16,.40,.55,.83);
        V correction=new V(offset.Dot(side),0,offset.Dot(forward));
        if(paw!=2)p.fl+=correction;
        if(paw!=1)p.fr+=correction;
    }


    void Aim(ref Posture p,double dt,double weight)
    {
        V aim=path.cursor+path.velocity*.12-path.center;
        double yaw=Ease.Delta(Math.Atan2(aim.x,aim.z)-path.yaw);
        double gaze=Ease.Bound(yaw,-.85,.85);
        double attention=Ease.Follow(18,dt);
        look=Ease.Mix(look,gaze,attention);
        lookX=Ease.Mix(lookX,Ease.Bound((yaw-look)*2.4+.33*look,-1,1),attention);
        lookY=Ease.Mix(lookY,Ease.Bound((aim.Length-42)*.013,-.6,.6),attention);
        p.look.x+=look*weight;
        p.gazeX+=lookX*weight;p.gazeY+=lookY*weight;
    }
    void OverlayVoice(int key,double dt)
    {
        voice=false;
        if(key!=0)queued=key;
        if(queued!=0&&action!="spinFall"&&action!="purr360"&&action!="roll"&&action!="wake")
        {
            volume=queued==-2?.2:queued<0?.57:1;
            calling=0;voice=true;queued=0;
            if(Math.Cos(path.yaw)<.45 && path.screenSpeed<30)
                path.Pivot(-Math.PI/4,330/Pursuit.Radius);
        }
        if(calling>=0)
        {
            calling+=dt;
            if(calling>1.1)calling=-1;
        }
    }
    static V Plane(V raw,double unit)
    {
        return new V(raw.x/unit,0,raw.z/(unit*Axes.Below));
    }

    void Direct(ref FrameInput f,V pixels,V point,double dt)
    {
        bool moved=Pursuit.Visible(point-restAnchor)>2.5;
        bool eventNow=f.grab||f.press!=0||f.scroll!=0||f.volume!=0;
        if(moved||eventNow)
        {
            restAnchor=point;
            if(action!="roll")path.pivoting=false;
            manual="";
            if((action=="sleep"||action=="lieDown")&&f.scroll==0)
            {
                fastWake=true;
                shakes.Clear(pixels,f.time);
                Change("wake",.3);
            }
        }
        busyAge=f.busy?busyAge+dt:0;
        Demo(ref f,point);
        if(manual!=""&&age>=duration)manual="";
        bool playing=action=="spinFall"||action=="purr360";
        if(playing||f.scroll!=0||f.grab||manual!="")shakes.Clear(pixels,f.time,.16);
        int shake=shakes.Push(pixels,f.time);
        if(shake>0&&!playing)
        {
            Change(shake==2?"spinFall":"purr360",.14);
            centerOfPlay=Plane(shakes.Middle,f.unit);
            path.pivoting=false;
            playing=true;
        }
        if(action=="spinFall"&&age>=3.6 || action=="purr360"&&
            (age>=2.6 || Pursuit.Visible(point-centerOfPlay)>175 || f.press!=0||f.grab))
        {
            Change("idle",.18);
            playing=false;
            releaseTime=.25;
        }
        if(f.scroll!=0 && !playing)
        {
            Change("roll",.117);
            quietWheel=0;
            wheelSign=f.scroll>0?1:-1;
            if(path.screenSpeed<35)path.Pivot(-wheelSign*1.135,260/Pursuit.Radius);
        }
        if(action=="roll")
        {
            quietWheel+=dt;
            double speed=quietWheel>.16?3.3:1.18+Ease.Ramp(Math.Abs(f.scroll),120,480)*2;
            rollSpeed=Ease.Mix(rollSpeed,speed,Ease.Follow(14,dt));
            double next=rollPhase+rollSpeed*dt;
            if(quietWheel>.16 && Math.Floor(next+.1)>Math.Floor(rollPhase+.1))
            {
                Change("idle",.255);pause=.255;
            }
            rollPhase=next;
        }
        OverlayVoice(f.volume,dt);
        bool willHold=(f.grab||manual=="stretch")&&!playing;
        if(playing||willHold||action=="roll")
        {
            paw=pending=hit=0;
            if(playing)calling=-1;
        }
        else Tap(f.press,dt);
        heldTime=willHold?heldTime+dt:0;
        hold=Ease.Bound(hold+(willHold?dt/.24:-dt/.2),0,1);
        ball=willHold;
        if(moved||eventNow||manual!=""||paw!=0||calling>=0||playing||
            action=="roll"||action=="wake"||ball||f.demo!=null&&f.demo!="")
        {
            rest=0;standing=false;
        }
        else rest+=dt;
        if(rest>.5&&!standing && !path.pivoting)
        {
            standing=true;
            double goal=path.RestDirection(0,f.width/f.unit,0,f.height/f.unit/Axes.Below);
            if(Math.Abs(Ease.Delta(path.yaw-goal))>.04)path.Pivot(goal,95/Pursuit.Radius);
        }
        if(action=="spinFall")
        {
            double target=-Math.PI/4;
            if(age>.37&&age<1.48)
                path.yaw+=Ease.Delta(target-path.yaw)*Math.Min(1,dt/Math.Max(dt,1.44-age));
        }
        V pursuer=point;
        if(willHold)pursuer+=new V(0,0,7.5/Axes.Below);
        bool brake=shakes.Count>=2||action=="purr360";
        if(action=="purr360")pursuer=centerOfPlay;
        else if(brake)pursuer=Plane(shakes.Middle,f.unit);
        releaseTime=Math.Max(0,releaseTime-dt);
        path.Follow(pursuer,brake?new V():path.velocity,dt,action=="spinFall",brake,releaseTime>0);
        if(playing||action=="roll"||manual!=""&&manual!="stretch")return;
        if(action=="wake"&&age<(fastWake?.29:2.8)&&manual==""&&!eventNow)return;
        if(busyAge>.22&&path.screenSpeed<25)Change("loading",.31);
        else if(rest>2.2&&!path.pivoting)
        {
            if(action=="lieDown"&&age>=1.51)Change("sleep",.14);
            else if(action!="sleep")Change("lieDown",.13);
        }
        else if(rest>=1&&!path.pivoting)Change("sit",.34);
        else if(pause>0)pause-=dt;
        else TrackGait(dt);
    }

    Posture BasePose(double dt)
    {
        switch(action)
        {
            case "walk": return Gait(dt,false);
            case "run": return Gait(dt,true);
            case "sit": return Moves.Sit(age,false);
            case "loading":
                if(manual=="loading"||rest>=1)return Moves.Sit(age,true);
                Posture lp=Moves.Idle(age);
                lp.spinner=1;
                return lp;
            case "lieDown":
            {
                double u=Ease.Limit((manual=="lieDown"?0:.2775)+age/2.1);
                Posture p=Moves.Settle(u);
                if(manual!="lieDown")p.snooze=Ease.Ramp(u,.91,.99);
                return p;
            }
            case "sleep": return Moves.Sleep(age);
            case "wake":
                return Moves.Wake(Ease.Limit(fastWake?age/.88:age/2.8));
            case "roll": return Moves.Roll(rollPhase);
            case "purr360": return Moves.Purr(Ease.Limit(age/2.6));
            case "spinFall": return Moves.Stumble(Ease.Limit(age/3.6));
            case "wash": return Moves.Wash(Ease.Limit(age/2.45));
            case "knead": return Moves.Knead(Ease.Limit(age/2.65));
            default: return Moves.Idle(age);
        }
    }

    void Enliven(ref Posture p,double dt)
    {
        bool busy=action=="spinFall"||action=="roll"||action=="sleep"||action=="wake";
        // Second-order ear spring driven by acceleration, turns and paw impacts.
        double accel=(path.speed-prevSpeed)/Math.Max(.008,dt);
        prevSpeed=path.speed;
        double impulse=Ease.Bound(accel*.00045,-.28,.28)+(hit!=0?.26:0);
        int steps=Math.Max(1,(int)Math.Ceiling(dt/.012));
        double h=dt/steps;
        for(int i=0;i<steps;i++)
        {
            earVel+=((-earSpring)*260-earVel*16+impulse*42)*h;
            earSpring=Ease.Bound(earSpring+earVel*h,-.35,.35);
            impulse=0;
        }
        // Natural gentle blink cadence (including occasional playful double-blink).
        blink+=dt;
        if(blink>4.4)blink-=4.4;
        if(!busy && p.open>.6 && p.happy<.3 && p.dizzy<.1)
        {
            double dip=Ease.Window(blink,3.82,3.90,3.95,4.06);
            p.open=Math.Min(p.open,1-.95*dip);
        }
        // Organic ear rebound, curiosity head-tilt and expressive tail tip wag.
        double pace=Ease.Ramp(path.screenSpeed,15,240);
        double excited=Ease.Limit(pace*.45+(paw!=0?.85:0)+(calling>=0?.7:0)+(hold>0?.75:0)+
            (action=="purr360"?.95:0)+(action=="knead"?.78:0)+(action=="wash"?.62:0));
        if(!busy)
        {
            double sway=Math.Sin(step*2.1);
            double twitch=Ease.Pulse(Ease.Fraction(step*.22),.68,.045);
            double turnEar=Ease.Bound(path.turnRate*.022,-.12,.12);
            p.earL+=.04*Math.Sin(step*3.4)+.11*twitch+earSpring+turnEar;
            p.earR+=.04*Math.Sin(step*3.4+.9)+earSpring-turnEar;
            p.spreadL+=.06*twitch+.05*excited+Math.Abs(earSpring)*.45;
            p.spreadR+=.05*excited+Math.Abs(earSpring)*.45;
            if(action=="idle"||action=="sit")
            {
                double tilt=Ease.Bound(look*.28,-.20,.20)+.05*sway;
                p.look.z+=tilt;
            }
            p.tiltTip+=.26*Math.Sin(step*3.1)+.35*excited*Math.Sin(step*5.8);
            p.spark=Ease.Limit(p.spark+excited*.85+.25*Ease.Ramp(path.speed,12,180));
            p.smile=Ease.Limit(p.smile+.45+.45*excited+(action=="sit"?.28:0));
            p.blush=Ease.Limit(p.blush+.20+.62*excited+(p.happy>.4?.35:0));
        }
        else if(action=="sleep")
        {
            p.blush=Math.Max(p.blush,.34);
            p.smile=Math.Max(p.smile,.38);
        }
    }

    public void Step(FrameInput f)
    {
        double dt=Ease.Bound(f.dt,.001,.06);
        double unit=f.unit>0?f.unit:1;
        V pixels=new V(f.x,0,f.y);
        V point=Plane(pixels,unit);
        if(!initialized||f.reset)
        {
            Reset(point,pixels,f.time);
            dt=.016;
        }
        step+=dt;
        path.Observe(point,f.time);
        Direct(ref f,pixels,point,dt);
        age+=dt;
        if(path.screenSpeed<12)stillTime+=dt; else stillTime=0;

        Posture target=BasePose(dt);
        double t=blend>0?Ease.Smooth(age/blend):1;
        body=t<1?Posture.Mix(previous,target,t):target;

        Posture p=body;
        if(action=="wake")p.snooze*=Ease.Ramp(age,.10,0);
        bool clipped=action=="roll"||action=="purr360"||action=="spinFall"||
            action=="sleep"||action=="lieDown"||action=="wake"||action=="wash"||action=="knead";
        double swayWeight=clipped?0:(action=="sit"||action=="loading")?.18:1;
        path.Sway(ref p,dt,swayWeight);

        double aimWeight=clipped||action=="sit"||action=="loading"?0:1;
        if(paw!=0)aimWeight=Math.Max(aimWeight,1);
        Aim(ref p,dt,aimWeight);

        if(paw!=0)
            Strike(ref p,point,Ease.Ramp(path.speed,25,160));
        if(calling>=0)
            Moves.Call(ref p,calling,volume);
        if(hold>0)
            Moves.Carry(ref p,heldTime,Ease.Smooth(hold));

        Enliven(ref p,dt);

        bool stationary=action=="idle"||action=="sit"||action=="loading";
        bool lifted=action=="roll"||action=="purr360"||action=="spinFall"||
            action=="sleep"||action=="lieDown"||action=="wake"||action=="wash";
        feet.Plant(ref p,path,dt,paw,stationary,lifted,hold);

        p.yaw+=path.yaw;
        pose=p;

        if(action=="spinFall"||action=="purr360"||action=="roll")state=action;
        else if(ball)state="stretch";
        else if(paw!=0)state=paw==1?"pawLeft":paw==2?"pawRight":"pawBoth";
        else if(calling>=0)state="meow";
        else state=action;

        x=path.center.x*unit;
        y=path.center.z*unit*Axes.Below;
    }
}

