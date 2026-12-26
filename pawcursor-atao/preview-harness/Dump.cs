using System;
using System.IO;
internal sealed partial class Cat
{
    public int[] Pixels{get{return pixels;}}
    public int W{get{return w;}}
    public int H{get{return h;}}
}
static class Program
{
    static void Main(string[] args)
    {
        string[] demos={"sit","walk","pawLeft","idle","lieDown"};
        foreach(int coat in new[]{7,4})
        foreach(string demo in demos)
        {
            var k=new Kitten();var cat=new Cat(2);
            double t=0;
            for(int i=0;i<240;i++)
            {
                t+=1/60.0;
                var fi=new FrameInput{time=t,dt=1/60.0,x=600+(demo=="walk"?i*3:0),y=500,width=1600,height=900,unit=1,demo=i>2?demo:null,reset=i==0};
                k.Step(fi);
            }
            cat.Draw(null,coat,k.pose,t);
            using(var fs=File.Create("/tmp/atao-frames/"+coat+"-"+demo+".raw"))
            {
                var bw=new BinaryWriter(fs);bw.Write(cat.W);bw.Write(cat.H);
                foreach(int p in cat.Pixels)bw.Write(p);
            }
            Console.WriteLine(coat+" "+demo+" "+k.state);
        }
    }
}
