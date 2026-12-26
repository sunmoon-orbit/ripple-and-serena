using System;

internal static partial class Moves
{
    static V CounterStep(V foot,double angle)
    {
        return new V(foot.x*Math.Cos(angle)-foot.z*Math.Sin(angle),foot.y,
            foot.z*Math.Cos(angle)+foot.x*Math.Sin(angle));
    }
    // The strike is an overlay. A walking kitten can swat without resetting
    // its stride; the other three paws counter-rotate to support the wind-up.
    public static void Swat(ref Posture p,int paw,double t,double facing,double moving)
    {
        bool pair=paw==3;
        int sign=paw==2?-1:1;
        int hand=sign==1?0:1;
        double turn=sign*facing;
        double rear=1-Fade(turn,-.68,.68)*Fade(turn,2.22,1.53);
        double coil=pair?Hold(t,0,.084,.086,.27):0;
        double up=pair?Fade(t,.075,.265):Fade(t,0,.24);
        double down=Ease.Limit((t-(pair?.27:.24))/(pair?.13:.16));
        down*=down;
        double high=up*(1-down), press=down*(1-Fade(t,pair?.58:.565,.765));
        double wind=pair?-.663*Math.Sin(facing)*Hold(t,.04,.25,.276,.4):sign*.419*rear*high;
        double mass=1-.55*moving;
        double push=Hold(t,.4,.536,.54,.619);
        double recovering=Fade(t,pair?.58:.55,.775);
        double shift=pair?0:sign*(-4*high+2*press);
        double arch=high*(pair?13.5:6.5)-(pair?4.5*coil:0);
        p.yaw+=wind*(1-.6*moving);
        p.hips+=new V(0,(pair?-7*Ease.Limit(coil+high):-7*high-1.5*press),
            (pair?3.1:L(1.5,3.5,rear))*high+(pair?5.5:4.5)*press)*mass;
        p.chest+=new V(shift,arch-press*(pair?10:9)-push*(pair?.86:.7),
            high*(pair?-14:-12+5*rear)+(pair?-.5*coil:0)+4*press)*(1-.3*moving);
        double headUp=(pair?12:4)*high-7*coil;
        double recover=down*(1-Fade(t,pair?.58:.55,1));
        double load=down*(1-Fade(t,pair?.56:.54,.87));
        p.head+=new V(pair?0:-9*sign*high,headUp-load*(pair?16:14)-push*(pair?1.45:1),
            (pair?-14:-11+2.5*rear)*high+(pair?3:2)*load)*(1-.15*moving);
        p.look+=new V(pair?0:sign*((.07-.04*rear)*high+.105*press),
                    pair?.107*coil-.07*high+.28*load:.033*high+.245*load,
                    pair?0:sign*(-(.24+.04*rear)*high+.09*press));
        if(!pair)p.chestTilt+=sign*.174*(high+.67*press);
        double ear=pair?.18*high+.14*coil+.54*load-.09*Bump(t,.66,.08):.16*high+.46*load-.08*Bump(t,.64,.08);
        p.earL+=ear;p.earR+=ear;
        p.spreadL+=.17*load;p.spreadR+=.17*load;
        // Elastic squash-and-stretch: lengthen at peak windup, compress on impact, rebound softly.
        double squash=Bump(t,.44,.075)*(pair?.09:.06);
        double rebound=Bump(t,.60,.085)*(pair?.035:.022);
        p.scale*=1+(pair?.062:.035)*high-squash+rebound;
        p.spark=Math.Max(p.spark,Ease.Limit((high+press)*.95));
        p.blush=Math.Max(p.blush,.48*Ease.Limit(high+press));
        double tailAction=Hold(t,.29,.46,.59,.83);
        p.tailRise+=pair?-.42*Hold(t,.13,.31,.34,.45)+.44*tailAction:.22*tailAction;
        p.tailSide+=pair?0:sign*(-.19*high+.10*press);
        p.hook+=pair?.42*high:sign*(-.18*high+.28*press);
        double pull=Ease.Limit((t-(pair?.57:.55))/(pair?.43:.45));
        double recoil=7.4*Math.Pow(Lift(pull),1.45);
        double recovery=1-Math.Pow(1-pull,2.3);
        double flare= t<.4?0:Math.Pow(Ease.Limit(1-(t-.4)/.34),1.25);
        for(int i=0;i<4;i++)
        {
            double side=i%2==0?1:-1;
            if(i<2&&(i==hand||pair))
            {
                V start=p.Foot(i);
                V raise=pair?new V(39*side,58,9):new V((27+11*rear)*side,47+8*rear,25.6-15.6*rear);
                V contact=new V(side*(pair?7.5:5),0,40+(pair?0:.6*push));
                V takeoff=V.Mix(start,raise,high)+new V(side*1.4,5.2,2)*coil;
                V goal=V.Mix(contact,start,recovery)+V.Y*recoil;
                p.Put(i,V.Mix(takeoff,goal,down));
                double curl=.52*coil+(pair?.26:.24-.06*rear)*high+.08*recoil;
                if(i==0){p.curlFL=curl;p.slapL=flare;}else{p.curlFR=curl;p.slapR=flare;}
            }
            else
            {
                V foot=p.Foot(i);
                V planted=CounterStep(foot,wind);
                if(i<2)planted.z-=press;
                p.Put(i,V.Mix(planted,foot,moving));
            }
        }
    }

    public static Posture Roll(double phase)
    {
        Posture p=Posture.Stand();
        p.pitch=Ease.Tau*phase;
        p.pivot=22;
        p.offset.y=2*Ease.Smooth(.5+.5*C(phase-.36));
        p.hips=new V(0,18,-10);p.chest=new V(0,26,0);
        p.head=new V(0,21,14);p.look.y=.56;
        p.fl=new V(7,3,6);p.fr=new V(-7,3,6);
        p.bl=new V(9,2,-2);p.br=new V(-9,2,-2);
        p.curlFL=p.curlFR=p.curlBL=p.curlBR=1;
        p.Tail(-2.01,0,-2.09,0);p.ground=0;
        p.Ears(1.17,0);
        return p;
    }

    public static void Call(ref Posture p,double age,double volume)
    {
        double t=Ease.Limit(age/1.1);
        double voice=Hold(t,.018,.178,.71,.98);
        double lift=voice*(.78+.22*volume)-.12*Bump(t,.035,.051);
        p.hips.y-=1.5*lift;
        p.chest+=new V(0,3,1.5)*lift;
        p.head+=new V(0,6,3)*lift;
        p.look.y-=.335*lift;
        p.look.z+=.033*S(t*2.7-.34)*voice;
        p.earL+=.35*voice;p.earR+=.35*voice;
        p.spreadL+=.28*voice;p.spreadR+=.28*voice;
        p.tailRise=L(p.tailRise,1.15,voice);
        p.bend=L(p.bend,.44,voice);
        p.happy=Hold(t,.048,.144,.79,.96);
        p.mouth=Hold(t,.065,.165,.79,.94)*(.97+.06*S(t*7));
        p.call=Hold(t,.09,.174,.79,.94);
        p.phase=t;
    }
    public static void Carry(ref Posture p,double time,double weight)
    {
        Posture q=p;
        // Playful kitten pounce-crouch: alternating gentle paw batting on the
        // yarn ball, eager rump wiggle, perked ears and excited tail swish.
        double t=time/2.2,sway=S(t),bob=sway*sway;
        double bat=S(time*2.6),batL=Math.Max(0,bat),batR=Math.Max(0,-bat);
        q.hips=new V(2.1*sway,32.5+.8*bob,-20.75+.9*C(t));
        q.chest=new V(-.8*bat,18.0+1.1*bob,11.6-.75*bob);
        q.head=new V(-.9*bat,40.8+1.3*bob,19.8-.75*bob);
        q.hipTilt=.12*sway;
        q.chestTilt=.11*bat;
        q.look=new V(.07*sway,.085+.04*bob,.09*sway);
        q.fl=new V(6.6,12.5+3.6*batL,40+2.2*batL);
        q.fr=new V(-6.6,12.5+3.6*batR,40+2.2*batR);
        q.bl.z-=5;q.br.z-=5;
        q.Tail(1.32+.08*bob,.28*sway,.62,-.14+.28*C(t));
        q.ripple=.22;q.wave=Ease.Tau*t*1.5;
        q.tiltTip=.45*S(t*1.5-.2);
        q.Ears(.20+.06*bob,.16);
        q.open=1-Bump(Ease.Fraction(t),.5,.04);
        q.curlFL=.42+.28*batL;q.curlFR=.42+.28*batR;
        q.spark=.88;q.blush=.56;q.smile=.75;
        q.stretch=1;
        p=Posture.Mix(p,q,.9*weight);
        p.fl=V.Mix(p.fl,q.fl,weight);
        p.fr=V.Mix(p.fr,q.fr,weight);
    }

    public static Posture Wake(double t)
    {
        Posture p=Sleep(0);
        double peek=Fade(t,.01,.128),rise=Fade(t,.18,.338),bow=Fade(t,.34,.5),up=Fade(t,.604,.752);
        double yawn=Hold(t,.37,.44,.51,.59);
        p.snooze=1-Fade(t,0,.05);
        p.head.y+=10*peek;p.look=V.Mix(p.look,new V(.45,0,.07),peek);
        p=Posture.Mix(p,Posture.Stand(),rise);
        p.open=Ease.Limit(.52*peek-.45*Bump(t,.175,.042)+.14*rise-.66*bow+.46*up+.54*Fade(t,.865,.935)-.43*Bump(t,.85,.057));
        p.hips.y=L(12,22,Fade(t,.209,.367))+11.5*bow-4.8*up;
        p.hips.z=L(-15,-14,rise)-5.0*bow+2.2*up;
        p.chest=V.Mix(new V(-2,12,5),new V(0,19,7),rise)+new V(0,-7.2,0)*bow;
        p.head=V.Mix(new V(4,p.head.y,22),new V(0,39.5,18),rise)+new V(0,-14.0,3.2)*bow;
        p.look.y+=.06*rise-.31*bow;
        p.scale=1+.04*bow*(1-up);
        p.mouth=.62*yawn;
        p.happy=.55*yawn;
        p.blush=.48*yawn;
        p.tailRise=-.17+1.90*Fade(t,.237,.524);
        p.tailSide=1.47*(1-Fade(t,.218,.449));
        p.bend=.98*Fade(t,.21,.419)-.25*Fade(t,.5,.65);
        p.hook=2.44-2.88*Fade(t,.225,.421);
        p.tiltTip=.42*yawn*S(t*14);
        p.fl.z=p.fr.z=9+9*rise+22*Fade(t,.32,.502);
        p.fl.y=4*Bump(t,.30,.07)+5*Bump(t,.669,.067);
        p.fr.y=3*Bump(t,.325,.07)+4*Bump(t,.695,.063);
        p.bl.z=p.br.z=L(p.bl.z,-18,rise);
        double open=p.open,mouth=p.mouth,happy=p.happy,blush=p.blush;
        p=Posture.Mix(p,Idle(0),up);
        p.open=open;p.mouth=mouth;p.happy=happy;p.blush=blush;
        double shake=Hold(t,.747,.785,.875,.923)*S(t*16.5+.24);
        p.look.x+=shake*.21;p.look.z+=shake*.25;
        p.earL+=shake*.32;p.earR-=shake*.32;
        p.spreadL+=Math.Abs(shake)*.22;p.spreadR+=Math.Abs(shake)*.22;
        p.head.y+=Bump(t,.766,.132)*2.2;
        return p;
    }


    static double RoundedTurn(double time,double start,double end,double ease)
    {
        // Constant speed through the middle; finite acceleration on both ends.
        double t=Ease.Bound(time-start,0,end-start),d=end-start;
        double w=t<ease?t*t/(2*ease):t>d-ease?d-ease-(d-t)*(d-t)/(2*ease):t-.5*ease;
        return w/(d-ease);
    }
    static void Prance(ref Posture p,double step,double weight)
    {
        for(int i=0;i<4;i++)
        {
            double side=(i==0||i==3)?1:-1;
            double phase=step-.017*i;
            double angle=weight*.27*S(phase*2);
            V paw=CounterStep(p.Foot(i),angle*side);
            paw.y=weight*12*Math.Max(0,-side*C(phase));
            p.Put(i,paw);
        }
    }
    public static Posture Purr(double t)
    {
        Posture p=Posture.Stand();
        double wind=Bump(t,.076,.081),up=Hold(t,.087,.179,.795,.948);
        double cycle=3.9*(t-.114);
        p.yaw=Ease.Tau*RoundedTurn(t,.083,.897,.14);
        p.hips.y+=up*(2.3+.8*S(cycle+.03))-2.5*wind;
        p.chest.y+=up*(3.5+.9*S(cycle-.063))-3*wind;
        p.hips.x=-1.3*up*C(cycle);p.chest.x=-p.hips.x;
        p.hipTilt=.07*up*C(cycle);p.chestTilt=-p.hipTilt;
        p.head+=new V(0,up*(5+S(cycle+.06))-4.5*wind,-up);
        p.look=new V(.244*up,-.12*up+.12*wind,.12*up*S(t-.052));
        Prance(ref p,cycle,Hold(t,.115,.164,.834,.917));
        p.Tail(.873+.698*Hold(t,.055,.17,.85,.979),0,L(.83,.1,up),-.4-.18*up+.15*up*C(cycle*2));
        p.happy=Hold(t,.08,.16,.9,.98);
        p.hearts=Hold(t,.17,.25,.88,.955);
        p.phase=t*2;
        return p;
    }

    // The tumble has four independent rhythms: spin, wobble, flop and rise.
    // Model the rapid spin with a decelerating angular velocity, not a
    // shortest-path rotation, so a dropped frame cannot reverse it.
    static double SpinAngle(double t)
    {
        if(t<.05)return -.45*Fade(t,0,.05);
        if(t<.1)return -.45+2.83*Math.Pow((t-.05)*20,1.83);
        if(t<.40)return 3*Ease.Tau-(3*Ease.Tau-2.38)*Math.Pow((.40-t)/.30,1.76);
        return 3*Ease.Tau-.611*Hold(t,.4,.617,.82,.934);
    }
    public static Posture Stumble(double t)
    {
        Posture p=Posture.Stand();
        double crouch=Fade(t,0,.05),rise=Fade(t,.05,.13),fade=Fade(t,.345,.415),spin=rise*(1-fade);
        double angle=SpinAngle(t),step=angle/Ease.Tau;
        p.offset=new V(Math.Sin(angle),0,Math.Cos(angle))*(spin*3.5);
        p.yaw=angle;
        p.roll=-.106*spin*S(t*9.5-.068);
        p.hips.y-=7*crouch-3*rise+2*fade;
        p.chest.y-=7.5*crouch-4*rise+2*fade;
        p.head.y-=11*crouch-6*rise+4*fade;
        p.look=new V(-.24*(crouch-rise),-.03*spin,.12*spin*C(t*12));
        p.Tail(.873-.35*spin,.24*(crouch-rise)-.44*spin,.83-.66*spin,-.39+.8*(crouch-rise)-1.27*spin);
        Prance(ref p,step*2.25,spin);
        p.dizzy=Fade(t,.135,.178);
        p.phase=t*5.25;
        if(t<.375)return p;
        double wobble=Hold(t,.375,.414,.50,.57);
        p.roll+=wobble*(-.16+.43*Fade(t,.431,.516));
        p.hips.x=p.chest.x=wobble*(2.7-6.7*Fade(t,.433,.511));
        p.head.x=1.32*p.hips.x;
        p.head.y+=wobble*Fade(t,.439,.51);
        p.fl.y+=wobble*17*Fade(t,.43,.51);p.bl.y+=wobble*9*Fade(t,.43,.51);
        p.tailSide+=.49*wobble*C(t*6+.33);
        p.hook+=1.4*wobble*C(t*5+.82);
        if(t<=.51)return p;
        Posture side=Posture.Stand();
        side.hips=new V(0,1,-10.5);side.chest=new V(0,1,18);
        side.head=new V(0,14,33);side.look=new V(.16,.44,.12);
        side.offset.y=7;side.roll=Math.PI/2;
        side.fl=new V(14,-16,25);side.fr=new V(-16,-10,21);
        side.bl=new V(17,-13,-16);side.br=new V(-17,-13,-13);
        double fall=Ease.Limit((t-.51)/.06);
        p=Posture.Mix(p,side,fall*fall);
        p.hips.x+=5.5*Bump(t,.555,.019);
        p.chest.x+=5.5*Bump(t,.555,.019);
        if(t>.57)
        {
            var flop=Posture.Stand();
            double toes=S(t*15),kick=C(t*13.2);
            flop.offset.y=9+4*Bump(t,.607,.037);
            flop.roll=2.618+.27*Bump(t,.61,.021);
            flop.hips=new V(-10.39,19,-7.5);flop.chest=new V(-10.39,19,20);
            flop.head=new V(-12.39,28,36);flop.look=new V(-.44,1.08,.09);
            flop.fl=new V(13.6,-19,22+2.7*toes);flop.fr=new V(-34.4,-15,22-3*kick);
            flop.bl=new V(15.6,-14,-13-3*toes);flop.br=new V(-28.4,-17.5+kick,-13+2*toes);
            flop.Tail(.44,0,.35*S(t*10-.16),-.96);
            p=Posture.Mix(side,flop,Fade(t,.57,.61));
            if(t>.82)
            {
                Posture crouched=Posture.Stand();
                crouched.hips=new V(6,11,-16.5);crouched.chest=new V(6,12,14);
                crouched.head=new V(7,31,21);crouched.offset.y=3.45;crouched.roll=.71;
                crouched.look=new V(.05,.24,.12);
                crouched.fl=new V(14,-10,21);crouched.fr=new V(-13,-8,16);
                crouched.bl=new V(15,-9,-17);crouched.br=new V(-10,-10,-17);
                double knee=Fade(t,.82,.88);
                p=Posture.Mix(flop,crouched,knee);
                p.hips.y-=3.2*Bump(t,.86,.023);p.chest.y-=3.2*Bump(t,.86,.023);
                p=Posture.Mix(p,Idle(0),Fade(t,.88,.96));
                p.roll=t<.88?p.roll:.71*(1-Fade(t,.875,.931));
                p.look.z+=.13*Bump(t,.92,.045);
            }
        }
        p.yaw=angle;p.dizzy=1-Fade(t,.852,.887);
        p.stars=Hold(t,.536,.58,.865,.896);
        p.phase=t*5.25;
        return p;
    }

    public static Posture Wash(double t)
    {
        Posture p=Sit(t*2.45,false);
        double active=Hold(t,.05,.15,.85,.96);
        // Two authentic cat-grooming cycles: dip to lick paw, then sweep up
        // over cheek and fold the ear down before springing it back up.
        double cyc=Ease.Fraction(Ease.Limit((t-.12)/.76)*2);
        double lick=Hold(cyc,0,.18,.30,.46);
        double sweep=Ease.Limit((cyc-.38)/.56);
        double arc=Lift(sweep);
        double earBrush=Bump(sweep,.48,.22);

        p.chest.y+=2.2*active;
        p.head+=new V(2.8*active-1.8*lick,-4.8*active-2.8*lick+3.0*arc,3.5*active+2.0*lick);
        p.look=new V(.32*active-.14*lick,.24*active+.22*lick-.12*arc,-.22*active-.18*arc);
        V idlePaw=p.fl;
        V lickPos=new V(13.5,35.5,29.5);
        V wipePos=new V(22.0-4.5*sweep,46+13.0*arc,20.5+4.5*Math.Cos(sweep*Math.PI));
        V pawGoal=V.Mix(wipePos,lickPos,lick);
        p.fl=V.Mix(idlePaw,pawGoal,active);
        p.curlFL=(.35+.48*lick+.35*arc)*active;
        // Fold the ear under the brushing paw, then pop back up!
        p.earL+=(.78*earBrush-.14*Bump(sweep,.78,.14))*active;
        p.spreadL+=.32*earBrush*active;
        p.mouth=.34*lick*active;
        p.happy=(.76*arc+.38*lick)*active;
        p.open=1-(.85*arc+.48*lick)*active;
        p.blush=.62*active;
        p.smile=.78*active;
        p.tiltTip=.48*S(t*2);
        return p;
    }

    public static Posture Knead(double t)
    {
        Posture p=Posture.Stand();
        double active=Hold(t,.05,.16,.84,.96);
        double step=t*4.0;
        double wave=S(step);
        double left=Math.Max(0,wave),right=Math.Max(0,-wave);
        double pressL=Math.Max(0,-wave),pressR=Math.Max(0,wave);
        p.hips=new V(-1.8*wave*active,30.2+2.2*active,-17.5);
        p.chest=new V(2.2*wave*active,20.5-2.6*active+1.8*Math.Abs(wave),13.8);
        p.head=new V(2.0*wave*active,42.5-2.8*active+1.6*Math.Abs(wave),23.8);
        p.scale=1-.028*Math.Abs(wave)*active;
        p.chestTilt=.23*wave*active;
        p.hipTilt=-.11*wave*active;
        p.look=new V(.18*active,.22*active+.06*Math.Abs(wave),.18*wave*active);
        // Alternating soft lift-and-curl vs gentle cushion press.
        p.fl=new V(8.8+1.2*pressL*active,13.5*left*active,21.5+6.2*left*active-1.2*pressL*active);
        p.fr=new V(-8.8-1.2*pressR*active,13.5*right*active,21.5+6.2*right*active-1.2*pressR*active);
        p.curlFL=(.18+.80*left)*active;
        p.curlFR=(.18+.80*right)*active;
        p.bl=new V(10.5,0,-18);p.br=new V(-10.5,0,-18);
        p.Tail(1.22,.28*wave,.62,.46*S(step*.5));
        p.ripple=.18;p.wave=Ease.Tau*t*1.5;
        p.Ears(.20*active,.18*active);
        p.happy=.86*active;
        p.open=1-.86*active;
        p.blush=.76*active;
        p.smile=.90*active;
        p.tiltTip=.56*C(step*.5);
        p.hearts=.50*Hold(t,.18,.30,.75,.90);
        p.phase=t*2;
        return p;
    }
}
