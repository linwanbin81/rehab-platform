package edu.course.rehabnext;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.util.*;
import java.util.function.Function;
import static edu.course.rehabnext.Observation.*;

final class ShoulderAnalysis {
    private static final JsonNode RULES;
    static {
        try (var source = ShoulderAnalysis.class.getResourceAsStream("/shoulder-rules.json")) {
            if (source == null) throw new IOException("Missing shoulder rules");
            RULES = new ObjectMapper().readTree(source);
        } catch (IOException e) { throw new ExceptionInInitializerError(e); }
    }
    static boolean supported(String exercise) { return "assisted_abduction".equals(exercise) || "pulley_flexion".equals(exercise); }
    static double startMin(String exercise) { return RULES.path(exercise).path("startMin").asDouble(); }
    static double startMax(String exercise) { return RULES.path(exercise).path("startMax").asDouble(); }
    record Joint(String name, String status, Double confidence) {}
    record Features(Double angle, Double elbowFlexion, Double trunkTilt, Double hipX, Double hipY, Double torsoLength,
                    String view, String expectedView, List<Joint> joints, List<String> issues) {}
    record Calibration(String status, double progress, Double baseline, Double noise, double startThreshold, double returnThreshold,
                       Double time, Double trunk, Double hipX, Double hipY, Double length) {}
    record Row(int repetition, double start, double end, String status, Double elbowMin, Double elbowMax, Double trunkMax, Double shiftMax,
               Map<String, Double> coverage, Map<String, Boolean> checks, Map<String, Double> evidenceTimes, List<String> reasons) {}
    record Evidence(String version, String expectedView, Setup setup, PostureTarget target, List<Calibration> calibrations,
                    List<Row> repetitions, Map<String, Integer> diagnosticCounts) {}
    private record Sample(double time, Features features) {}
    private final String exercise, side, expectedView;
    private final PostureTarget target;
    private final Setup setup;
    private final List<Sample> samples = new ArrayList<>();
    private final List<Calibration> calibrations = new ArrayList<>();
    private final List<Row> repetitions = new ArrayList<>();
    private final Map<String, Integer> diagnostics = new LinkedHashMap<>();
    private Calibration baseline;

    ShoulderAnalysis(String exercise, String side, PostureTarget target, Setup setup) {
        this.exercise = exercise; this.side = side; this.target = target; this.setup = setup;
        this.expectedView = RULES.path(exercise).path("view").asText();
    }
    static boolean usable(Point p) {
        return p != null && Math.min(p.visibility(), p.presence() == null ? 1 : p.presence()) >= RULES.path("visibility").asDouble()
                && p.x() >= .01 && p.x() <= .99 && p.y() >= .01 && p.y() <= .99;
    }
    private static double[] vector(Point a, Point b, Frame f) { return new double[]{(b.x() - a.x()) * f.width(), (b.y() - a.y()) * f.height()}; }
    private static double length(double[] v) { return Math.hypot(v[0], v[1]); }
    private static double angle(double[] a, double[] b) {
        double cosine=(a[0]*b[0]+a[1]*b[1])/(length(a)*length(b));
        return Math.toDegrees(Math.acos(Math.max(-1,Math.min(1,cosine))));
    }
    static Features inspect(Frame frame, String exercise, String side) {
        boolean right = "RIGHT".equals(side), single = frame.poses() == 1 && frame.points().size() == 33;
        int[] ids = right ? new int[]{12,14,16,24} : new int[]{11,13,15,23};
        String prefix = right ? "右" : "左";
        String[] names = {prefix+"肩",prefix+"肘",prefix+"手腕",prefix+"髋部"};
        var joints = new ArrayList<Joint>(); var issues = new ArrayList<String>();
        for (int i = 0; i < 4; i++) {
            Point p = single ? frame.points().get(ids[i]) : null;
            Double confidence = p == null ? null : Math.min(p.visibility(), p.presence() == null ? 1 : p.presence());
            String status = p == null ? "missing" : p.x()<.01 || p.x()>.99 || p.y()<.01 || p.y()>.99 ? "out_of_frame"
                    : confidence < RULES.path("visibility").asDouble() ? "low_confidence" : "visible";
            joints.add(new Joint(names[i], status, confidence));
            if (!"visible".equals(status)) issues.add(names[i] + switch(status) {case "missing" -> "未识别"; case "out_of_frame" -> "出画"; default -> "置信度不足";});
        }
        String expected = "pulley_flexion".equals(exercise) ? "side" : "front";
        if (!single) {
            issues.add(0, frame.poses()>1 ? "画面中有多人，暂停评价" : "未可靠识别到单个人体");
            return new Features(null,null,null,null,null,null,"unknown",expected,joints,issues);
        }
        Point s=frame.points().get(ids[0]), e=frame.points().get(ids[1]), w=frame.points().get(ids[2]), h=frame.points().get(ids[3]);
        double[] arm=vector(s,e,frame), trunk=vector(s,h,frame), forearm=vector(e,w,frame);
        Double primary=null, elbow=null, tilt=null, x=null, y=null, torsoLength=null; String view="unknown";
        if (usable(s)&&usable(e)&&usable(h)&&length(arm)>=12&&length(trunk)>=20) primary=angle(trunk,arm);
        else if (usable(s)&&usable(e)&&usable(h)) issues.add("肩部投影过短，请调整机位或距离");
        if (usable(s)&&usable(e)&&usable(w)&&length(arm)>=12&&length(forearm)>=10) elbow=angle(arm,forearm);
        else if (usable(s)&&usable(e)&&usable(w)) issues.add("前臂投影过短，肘姿态暂不可测");
        if (usable(s)&&usable(h)&&length(trunk)>=20) {
            tilt=Math.toDegrees(Math.atan2(-trunk[0],trunk[1])); x=h.x()*frame.width();y=h.y()*frame.height();torsoLength=length(trunk);
            Point other=frame.points().get(right?11:12);
            if (usable(other)) {
                double ratio=length(vector(s,other,frame))/torsoLength;
                if (ratio>=RULES.path("frontRatioMin").asDouble()) view="front".equals(expected)?"consistent":"suspect";
                else if (ratio<=RULES.path("sideRatioMax").asDouble()) view="side".equals(expected)?"consistent":"suspect";
            }
        }
        if ("suspect".equals(view)) issues.add("机位疑似与要求不符，请确认"+("front".equals(expected)?"正面":"训练侧侧面")+"拍摄");
        return new Features(primary,elbow,tilt,x,y,torsoLength,view,expected,joints,issues);
    }
    Features sample(Frame frame) {
        var features=inspect(frame,exercise,side); samples.add(new Sample(frame.time(),features));
        features.issues().forEach(issue->diagnostics.merge(issue,1,Integer::sum)); return features;
    }
    private static Double median(List<Double> numbers) {
        var sorted=numbers.stream().filter(Objects::nonNull).filter(Double::isFinite).sorted().toList();
        return sorted.isEmpty()?null:(sorted.get((sorted.size()-1)/2)+sorted.get(sorted.size()/2))/2;
    }
    void calibrate(double time, double baseAngle, double noise, double start, double returned) {
        var window=samples.stream().filter(s->s.time()>=time-1.2&&s.time()<=time).map(Sample::features).toList();
        baseline=new Calibration("ready",1,baseAngle,noise,start,returned,time,median(window.stream().map(Features::trunkTilt).toList()),
                median(window.stream().map(Features::hipX).toList()),median(window.stream().map(Features::hipY).toList()),median(window.stream().map(Features::torsoLength).toList()));
        calibrations.add(baseline);
    }
    void reset() { baseline=null; }
    private boolean scaleValid(Features f) { return baseline!=null&&baseline.length()!=null&&f.torsoLength()!=null&&f.torsoLength()/baseline.length()>=RULES.path("scaleMin").asDouble()
            &&f.torsoLength()/baseline.length()<=RULES.path("scaleMax").asDouble(); }
    private record Value(double time,double value) {}
    private record Metric(double coverage,boolean reliable,Value min,Value max) {}
    private Metric metric(List<Sample> rows, Function<Features,Double> getter, boolean viewOk) {
        var values=new ArrayList<Value>();
        for(var row:rows) {var value="suspect".equals(row.features().view())?null:getter.apply(row.features());if(value!=null&&Double.isFinite(value))values.add(new Value(row.time(),value));}
        double coverage=rows.isEmpty()?0:values.size()/(double)rows.size(); boolean gap=false;
        for(int i=1;i<values.size();i++) if(values.get(i).time()-values.get(i-1).time()>RULES.path("maxGap").asDouble())gap=true;
        if(!values.isEmpty()&&!rows.isEmpty()&&(values.get(0).time()-rows.get(0).time()>RULES.path("maxGap").asDouble()
                ||rows.get(rows.size()-1).time()-values.get(values.size()-1).time()>RULES.path("maxGap").asDouble()))gap=true;
        var sorted=values.stream().sorted(Comparator.comparingDouble(Value::value)).toList();
        return new Metric(Math.round(coverage*10000)/10000d,viewOk&&values.size()>=3&&coverage>=RULES.path("coverage").asDouble()&&!gap,
                sorted.isEmpty()?null:sorted.get(0),sorted.isEmpty()?null:sorted.get(sorted.size()-1));
    }
    void finish(Repetition rep) {
        var rows=samples.stream().filter(s->s.time()>=rep.start()-.001&&s.time()<=rep.end()+.001).toList(); var reasons=new ArrayList<String>();
        boolean viewOk=setup!=null&&Boolean.TRUE.equals(setup.confirmed())&&expectedView.equals(setup.view())&&!rows.isEmpty()
                &&rows.stream().filter(s->"suspect".equals(s.features().view())).count()/(double)rows.size()<.2;
        if(!viewOk)reasons.add("机位未确认或持续存疑，姿态不作达标判断");
        var elbow=metric(rows,Features::elbowFlexion,viewOk);
        var trunk=metric(rows,f->baseline!=null&&baseline.trunk()!=null&&f.trunkTilt()!=null&&scaleValid(f)
                ?Math.abs(((f.trunkTilt()-baseline.trunk()+540)%360)-180):null,viewOk);
        var shift=metric(rows,f->baseline!=null&&baseline.hipX()!=null&&baseline.hipY()!=null&&baseline.length()!=null&&f.hipX()!=null&&f.hipY()!=null&&scaleValid(f)
                ?Math.hypot(f.hipX()-baseline.hipX(),f.hipY()-baseline.hipY())/baseline.length():null,viewOk);
        var checks=new LinkedHashMap<String,Boolean>();
        checks.put("elbow",target!=null&&elbow.reliable()?elbow.min().value()>=target.elbowMin()&&elbow.max().value()<=target.elbowMax():null);
        checks.put("trunk",target!=null&&trunk.reliable()?trunk.max().value()<=target.trunkMax():null);
        checks.put("shift",target!=null&&shift.reliable()?shift.max().value()<=target.shiftMax():null);
        if(target==null)reasons.add("未配置姿态容差，数值仅供观察");
        if(!elbow.reliable())reasons.add("肘姿态观测不足或机位不可靠");
        if(!trunk.reliable()||!shift.reliable())reasons.add("躯干参照不足、距离变化较大或机位不可靠");
        String status=target==null?"not_configured":checks.containsValue(false)?"deviation":checks.containsValue(null)?"unobservable":"meets_checked";
        var times=new LinkedHashMap<String,Double>();
        Value worstElbow=target!=null&&elbow.min()!=null&&elbow.min().value()<target.elbowMin()?elbow.min():elbow.max();
        times.put("elbow",worstElbow==null?null:worstElbow.time()); times.put("trunk",trunk.max()==null?null:trunk.max().time());times.put("shift",shift.max()==null?null:shift.max().time());
        repetitions.add(new Row(repetitions.size()+1,rep.start(),rep.end(),status,elbow.min()==null?null:elbow.min().value(),elbow.max()==null?null:elbow.max().value(),
                trunk.max()==null?null:trunk.max().value(),shift.max()==null?null:shift.max().value(),Map.of("elbow",elbow.coverage(),"trunk",trunk.coverage(),"shift",shift.coverage()),checks,times,reasons));
    }
    Evidence evidence() {return new Evidence(RULES.path("version").asText(),expectedView,setup,target,List.copyOf(calibrations),List.copyOf(repetitions),new LinkedHashMap<>(diagnostics));}
}
