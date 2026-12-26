using System;

// Procedural gait cycles. Each foot has a stance interval at constant ground
// speed followed by a smooth swing, so stride follows distance, not a timer.
internal static partial class Moves
{
    static double C(double cycles){return Math.Cos(Ease.Tau*cycles);}
    static double S(double cycles){return Math.Sin(Ease.Tau*cycles);}
    static double Fade(double t,double a,double b){return Ease.Ramp(t,a,b);}
    static double Bump(double t,double c,double h){return Ease.Pulse(t,c,h);}
    static double Lift(double t){return Math.Sin(Math.PI*Ease.Limit(t));}
    static double Hold(double t,double a,double b,double c,double d){return Ease.Window(t,a,b,c,d);}
    static double L(double a,double b,double w){return Ease.Mix(a,b,w);}

    public static Posture Idle(double time)
    {
        double t=Ease.Fraction(time*.25),wave=S(t),breath=.5-.5*C(t*2);
        Posture p=Posture.Stand();
        p.hips.x=p.chest.x=.85*wave;
        p.hips.y+=.65*breath;p.chest.y+=1.15*breath;
        p.scale=1+.016*breath;
        double glance=Hold(t,.38,.58,.64,.84);
        p.head=new V(1.1*wave,53.75-.82*C(2*t-.09),23.2+.35*breath);
        p.look=new V(.13*glance,.025*S(t*2-.15),.095*glance);
        p.open=1-Hold(t,.265,.293,.311,.35);
        p.earL=.20*Bump(t,.596,.052)-.08*Bump(t,.648,.043)+.04*breath;
        p.spreadL=1.7*p.earL;
        p.earR=.18*Bump(t,.66,.05)+.04*breath;
        p.spreadR=1.45*p.earR;
        p.Tail(.90,.28*wave,.96-.16*C(t*2+.07),.58*S(t-.14));
        p.ripple=.08;p.wave=Ease.Tau*t;
        p.tiltTip=.22*S(t-.22);
        return p;
    }
    public static Posture Sit(double time,bool busy)
    {
        double t=Ease.Fraction(time/(busy?3.2:4)),w=S(t),breath=.5-.5*C(2*t);
        Posture p=Posture.Stand();
        p.hips=new V(0,14,-6);p.chest=new V(0,33.1+breath*1.05,3.5);
        p.scale=1+.014*breath;
        p.head=new V(.6*w,63.2-.75*C(2*t-.09),12.2);
        p.look=new V(.471,-.035+.025*breath,.15+(busy?.17:.075)*w);
        p.fl=new V(7.5,0,18);p.fr=new V(-7.5,0,18);
        p.bl=new V(16,0,8);p.br=new V(-16,0,8);
        p.Tail(.03,2.35+.09*w,.25*Bump(t,.55,.135),-2.1+.34*S(t-.10));
        p.tiltTip=.28*S(t-.25);
        p.open=1-Hold(t,.366,.392,.411,.448);
        if(busy){p.Ears(.11*w,.12*w);p.spinner=1;}
        return p;
    }
    public static Posture Sleep(double time)
    {
        Posture p=Posture.Stand();
        double t=Ease.Fraction(time/3.6),breath=.5-.5*C(t);
        p.hips=new V(6,12+1.25*breath,-15);p.chest=new V(-2,12+1.55*breath,5);
        p.head=new V(4,14.32-.48*C(t-.10),22);p.look=new V(.91,.17+.03*breath,.244);
        p.fl=new V(13,0,9);p.fr=new V(-4,0,16);
        p.bl=new V(17,0,1);p.br=new V(-9,0,-10);
        p.curlFL=p.curlFR=1;p.curlBL=p.curlBR=.6;
        p.scale=1+.038*breath;
        p.Tail(-.174,1.47,0,2.44+.12*breath);
        // Subtle dream ear twitch once per sleep breath cycle.
        double dream=.24*Bump(t,.72,.042)-.09*Bump(t,.77,.035);
        p.Ears(.14,.07);p.earL+=dream;p.spreadL=.1+dream*.8;
        p.open=0;p.snooze=1;
        return p;
    }
    public static Posture Settle(double t)
    {
        // Hips touch down first. Advance the forefeet before lowering the
        // shoulders, turn inwards, then fold the paws under the cheek.
        Posture p=Posture.Mix(Idle(0),Sit(0,false),Fade(t,.005,.26),Fade(t,.055,.302));
        if(t<.28)
        {
            p.look.z+=.03*Lift(t/.28);
            p.look.y+=.095*Fade(t,.02,.25);
            p.bl.y=p.br.y=6.8*Lift(t/.255);
            return p;
        }
        double lower=Fade(t,.373,.567),tuck=Fade(t,.59,.79),chin=Fade(t,.764,.92);
        Posture crouch=Sit(0,false);
        crouch.hips=new V(0,11,-11.55);crouch.chest=new V(0,12,6);
        crouch.head=new V(0,32,16);crouch.look=new V(.14,.10,.15);
        crouch.fl=new V(8,0,24);crouch.fr=new V(-8,0,24);
        crouch.bl=new V(14,0,-5);crouch.br=new V(-14,0,-5);
        var bed=Sleep(0);
        p=Posture.Mix(p,crouch,lower);
        p.hips.z=L(-6,-15,Fade(t,.35,.8));
        p.fl.y=2.4*Bump(t,.43,.05);
        p.fr.y=2.4*Bump(t,.506,.055);
        p.head.y=62.5-1.1*Fade(t,.28,.365)-29.4*Fade(t,.36,.61);
        p.head.z=12+4*Fade(t,.38,.6);
        p.look.y=.05+.05*lower;
        p.earL=p.earR=.14*lower;
        p=Posture.Mix(p,bed,tuck);
        p.hips.y+=1*Bump(t,.78,.115);
        p.chest.y+=1*Bump(t,.78,.115);
        p.hips.x=6*Fade(t,.61,.81);
        p.head.x=5*tuck-chin;
        p.head.y=62.5-1.1*Fade(t,.28,.365)-29.4*Fade(t,.36,.61)-9*Fade(t,.58,.8)-9.4*Fade(t,.78,.895)+.45*Fade(t,.89,.94);
        p.head.z=12+4*Fade(t,.38,.6)+5*Fade(t,.58,.815)+chin;
        p.look=new V(.47-.33*Fade(t,.38,.594)+.77*Fade(t,.605,.913),
            .05+.05*lower-.07*tuck+.14*chin,.15-.06*tuck+.15*chin);
        p.fl=V.Mix(new V(7.5,p.fl.y,18+lower*6),new V(13,0,19),tuck);
        p.fl.z-=10*Fade(t,.77,.905);
        p.fr=V.Mix(new V(-7.5,p.fr.y,18+lower*6),bed.fr,Fade(t,.59,.81));
        p.Tail(-.174*Fade(t,.63,.82),2.35-.88*Fade(t,.415,.82),0,-2.1+4.54*Fade(t,.40,.946));
        p.open=Ease.Limit(1-.3*Bump(t,.365,.045)-.26*Fade(t,.43,.6)-.72*Fade(t,.58,.815));
        p.snooze=0;p.scale=1-.055*Bump(t,.892,.05);
        return p;
    }

    public static Posture Stride(bool run,double phase,double distance)
    {
        double t=Ease.Fraction(phase);
        Posture p=Posture.Stand();
        if(run)
        {
            // Spine contracts on landing and extends through the flight phase,
            // with elastic volume stretch, trailing ear flap and flowing S-wave tail.
            double arch=C(t-.36),bob=2.3*C(2*t+.26);
            p.hips=new V(0,28+4.8*C(t+.14)+bob,-16-5.2*arch);
            p.chest=new V(0,29+4.3*C(t-.3)+bob,14+5.6*arch);
            p.head=new V(0,49.2+2.9*arch+bob*.85,27.2+5.4*arch);
            p.scale=1+.048*C(t-.30);
            p.look.y=.122+.125*C(t+.04);
            p.Tail(.52+.22*C(t-.18),.12*S(t),.62+.36*C(t-.42),.30*S(t-.16));
            p.ripple=.36;p.wave=-Ease.Tau*t;
            p.tiltTip=.32*S(t-.25);
            double earLag=.15+.14*C(t-.08);
            p.earL=earLag;p.earR=earLag+.03*S(t);
            p.spreadL=p.spreadR=.11+.08*S(t-.06);
        }
        else
        {
            double back=S(t-.06),lead=-C(t-.06);
            p.hips=new V(1.9*back,27.4+1.55*C(t*2+.38),-16.5);
            p.chest=new V(1.65*lead,29.1+1.5*C(t*2-.12),14);
            p.head=new V(-1.1*C(t-.12),52.1+1.35*C(t*2-.28),24.6+.9*C(t*2-.3));
            p.scale=1+.018*C(t*2-.15);
            p.hipTilt=.13*back;p.chestTilt=.105*lead;
            p.look=new V(0,.052+.048*C(t*2-.22),.048*C(t-.08));
            p.Tail(.86+.09*C(t*2+.2),.24*S(t-.20),1.06+.18*C(t*2-.05),-.56*S(t+.07));
            p.ripple=.14;p.wave=-Ease.Tau*t;
            p.tiltTip=.24*S(t-.15);
            double earBob=.055*C(t*2-.38);
            p.earL+=earBob;p.earR+=earBob;
        }
        for(int i=0;i<4;i++)
        {
            double curl;
            V step=Step(run,t,i,distance,out curl);
            p.Put(i,step);
            switch(i){case 0:p.curlFL=curl;break;case 1:p.curlFR=curl;break;case 2:p.curlBL=curl;break;default:p.curlBR=curl;break;}
        }
        return p;
    }
    static readonly double[] trot={.25,.75,0,.5}, gallop={.51,.43,0,.07};
    public static V Step(bool run,double t,int leg,double distance,out double curl)
    {
        bool front=leg<2;
        double phase=Ease.Fraction(t-(run?gallop:trot)[leg]);
        double duty=run?.27:.62, swing=Ease.Limit((phase-duty)/(1-duty));
        double center=run?(front?22:-16):(front?17:-17);
        double z=center+distance*(duty*.5-phase+Ease.Smooth(swing));
        double width=run?(front?7.5:9):8.6-1.4*Lift(swing);
        double y=Lift(swing+.09*Lift(swing*.94)*(.54-swing+.45));
        y=Lift(swing+.082*swing*(1-swing)*3.5);
        // The toes clear the ground quickly and then uncurl before landing.
        double height=run?(front?13:12):(front?10.5:9);
        double amount=Lift(swing);
        y=height*amount*(1.39-.8*swing);
        curl=(run?.9:.8)*Ease.Limit(amount*amount*(1.96-2.13*swing)+.39*amount*(1-swing));
        return new V((leg%2==0?1:-1)*width,y,z);
    }
}
