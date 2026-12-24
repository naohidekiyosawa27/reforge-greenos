"""Recalculate GreenOS report values from browser exports without application code."""

from hashlib import sha256
import json
import math
from pathlib import Path
import re
import sys
from zipfile import ZipFile


CHECKS = 0
CONTEXT = ""


def check(actual, expected, field, tolerance=1e-8):
    global CHECKS
    CHECKS += 1
    if expected is None or not isinstance(expected, (int, float)):
        assert actual == expected, (CONTEXT, field, actual, expected)
    else:
        assert isinstance(actual, (int, float)) and math.isclose(
            actual, expected, rel_tol=1e-10, abs_tol=tolerance
        ), (CONTEXT, field, actual, expected)


def read(folder, name):
    return json.loads((folder / (name + ".json")).read_bytes())


def clock(events, start, end):
    prior = 0
    elapsed = []
    for event in events:
        check(event[start], prior, "interval continuity in seconds")
        seconds = event[end] - event[start]
        assert seconds > 0, (CONTEXT, event)
        elapsed.append(seconds)
        prior = event[end]
    return elapsed


def display_values(text, expected, digits, decimal_separator="."):
    if expected is None:
        check(text, "N/A", "unknown presentation")
        return
    observed = re.findall(r"-?[\d,.]+", text.replace("−", "-"))
    check(len(observed), 1, "one numeric display value")
    number=observed[0]
    if digits==0:
        number=number.replace(",", "").replace(".", "")
    elif decimal_separator==",":
        number=number.replace(".", "").replace(",", ".")
    else:
        number=number.replace(",", "")
    check(float(number), expected, "display rounding", .500001 * 10 ** -digits)


def shielding(windows, job_end):
    # Sweep interval boundaries rather than merging windows as the product does.
    boundaries = sorted({0, job_end} | {point for window in windows for point in window})
    covered = [(a, b) for a, b in zip(boundaries, boundaries[1:])
               if any(left <= (a + b) / 2 <= right for left, right in windows)]
    return math.fsum(b - a for a, b in covered), math.fsum(
        b - a for a, b in covered if a >= 0 and b <= job_end
    )


def weld_usage(segments, totals, inputs):
    groups = []
    for segment in segments:
        if segment["state"] != "ARC_ON":
            continue
        start, end = segment["start_s"], segment["end_s"]
        if groups and groups[-1][1] == start:
            groups[-1][1] = end
        else:
            groups.append([start, end])
    weld = math.fsum(b - a for a, b in groups)
    windows = [(a - inputs["preFlow"], b + inputs["postFlow"]) for a, b in groups]
    shield, within_job = shielding(windows, totals["cycle"])
    purge = (totals["cycle"] - within_job) * inputs["extraPurge"] / 100
    return {"arcStarts": len(groups), "arcSeconds": weld, "weldMm": totals["activeMm"],
            "shieldSeconds": shield, "extraSeconds": purge,
            "argonLitres": (shield + purge) * inputs["argonFlow"] / 60,
            "fillerGrams": totals["activeMm"] * inputs["fillerGramsPerMeter"] / 1000,
            "tungstenElectrodeEquivalent": weld / (60 * inputs["tungstenArcMinutes"])}


def audit_path(report, display):
    assumptions = report["assumptions"]
    jobs = assumptions["jobsPerMonth"]
    accepted = assumptions["acceptedPercent"] / 100
    totals = {}
    for name, observed in zip(("original", "candidate"), report["jobs"], strict=True):
        segments = report["eventSeries"][name]["segments"]
        cycle = clock(segments,"start_s","end_s")
        travel = [event["state"] == "AIR_MOVE" for event in segments]
        distance = [math.dist(e["from_mm"],e["to_mm"]) for e in segments]
        for dt, span, is_air, event in zip(cycle, distance, travel, segments, strict=True):
            check(dt, span / assumptions["rapid" if is_air else "feed"], "profile-based event time")
            check(event["power_kw"], assumptions["idle" if is_air else "active"], "profile power")
        travel_time = math.fsum(dt for dt,is_air in zip(cycle,travel) if is_air)
        kwh = math.fsum(dt * e["power_kw"] / 3600 for dt,e in zip(cycle,segments))
        totals[name] = {"cycle":math.fsum(cycle), "travelSeconds":travel_time, "kWh":kwh,
                        "activeSeconds":math.fsum(dt for dt,is_air in zip(cycle,travel) if not is_air),
                        "activeMm":math.fsum(mm for mm,is_air in zip(distance,travel) if not is_air),
                        "travelMm":math.fsum(mm for mm,is_air in zip(distance,travel) if is_air)}
        expected={"cycleSeconds":totals[name]["cycle"],"travelMm":totals[name]["travelMm"],
                  "travelSeconds":travel_time,"kWhPerJob":kwh,"kWhPerAcceptedPart":kwh/accepted,
                  "kgCO2ePerAcceptedPart":kwh*assumptions["kgCO2ePerKwh"]/accepted}
        for key,value in expected.items():
            check(observed[key],value,key)
    original,candidate=totals.values()
    resource=report["resourceAI"]
    if report["mode"]=="Welding":
        weld=report["weldingConsumables"]
        inputs=weld["assumptions"]
        usage={name:weld_usage(report["eventSeries"][name]["segments"],total,inputs) for name,total in totals.items()}
        for name,data in usage.items():
            for key,value in data.items():
                check(weld[name][key],value,key)
        prices=(inputs["argonPricePerM3"]/1000,inputs["fillerPricePerKg"]/1000,inputs["tungstenPricePerElectrode"])
        savings=[]
        for row,key,price in zip(weld["rows"],("argonLitres","fillerGrams","tungstenElectrodeEquivalent"),prices,strict=True):
            a,b=(usage[name][key] for name in totals)
            check(row["original"],a,key+" original")
            check(row["candidate"],b,key+" candidate")
            check(row["price"],price,key+" unit price")
            check(row["savedPerJob"],a-b,key+" amount saved")
            check(row["savedPerMonth"],(a-b)*jobs,key+" monthly amount saved")
            cost=(a-b)*jobs*price
            check(row["monthlySavings"],cost,key+" monthly cost saved",1e-6)
            savings.append(cost)
        material_cost=math.fsum(savings)
        check(weld["monthlySavings"],material_cost,"TIG savings",1e-6)
        material=usage
    else:
        inputs=resource["assumptions"]
        if report["mode"]=="Laser":
            price=inputs["pricePerNm3"]
            material={name:inputs["flowNm3h"]*(run["activeSeconds"]+run["travelSeconds"]*inputs["travelValvePercent"]/100)/3600
                      for name,run in totals.items()}
        else:
            price=inputs["replacementCost"]
            material={name:run["activeSeconds"]/(60*inputs["lifeMinutes"]) for name,run in totals.items()}
        check(resource["original"],material["original"],"original modeled material")
        check(resource["candidate"],material["candidate"],"candidate modeled material")
        material_cost=(material["original"]-material["candidate"])*price*jobs
    check(resource["monthlySavings"],material_cost,"material monthly savings",1e-6)
    energy_cost=(original["kWh"]-candidate["kWh"])*assumptions["electricityPerKwh"]*jobs
    savings=energy_cost+material_cost
    check(report["electricityMonthlySavings"],energy_cost,"electricity savings")
    check(report["monthlySavings"],savings,"combined savings",1e-6)
    investment=assumptions["investment"]
    check(report["annualSimpleRoiPercent"],(12*savings-investment)/investment*100 if investment else None,"12 month ROI",1e-6)
    check(report["paybackMonths"],investment/savings if savings>1e-8 else None,"payback")
    display_values(display["monthlySavings"],savings,0)
    for row,text,(a,b) in zip(report["kpiIndices"]["rows"],display["kpiRows"],
        [(original[key],candidate[key]) for key in ("travelMm","cycle","kWh")],strict=True):
        check(row["index"],100*b/a,"KPI index")
        display_values(text,100*b/a,1)
    return {"mode":report["mode"],"currency":report["currency"],"jobs":jobs,"yieldPercent":assumptions["acceptedPercent"],
            "motion":totals,"material":material,"electricityMonthlySavings":energy_cost,
            "resourceMonthlySavings":material_cost,"monthlySavings":savings}


def cnc_program(program,inputs,tool_definitions):
    segments=program["segments"]
    time=clock(segments,"startS","endS")
    grid=program["grid"]
    stock=[grid["height"]]*len(program["finalHeights"])
    cell=grid["cell"]**2
    base=[inputs["machine"][key] for key in ("machine_idle_power_kw","auxiliary_power_kw")]
    volumes,energy=[],[]
    cut_seconds={}
    for event,dt in zip(segments,time,strict=True):
        check(event["estimated_duration_s"],dt,"CNC duration field")
        volume=0
        for index,height in event["changes"]:
            assert 0<=height<stock[index], (CONTEXT,"monotonic stock height",index)
            volume+=(stock[index]-height)*cell
            stock[index]=height
        check(event["removed_volume_mm3"],volume,"CNC event stock removal")
        kwh=None if None in base else math.fsum(base)*dt/3600+inputs["specificForce"]*volume/(3.6e9*inputs["efficiency"])
        check(event["estimated_energy_kwh"],kwh,"CNC physics energy")
        check(event["modeled_total_power_kw"],None if kwh is None else kwh*3600/dt,"CNC power")
        volumes.append(volume)
        energy.append(kwh)
        if volume>0:
            tool=event["tool_id"]
            entry=cut_seconds.setdefault(tool,{"rpm":event["spindle_speed_rpm"],"durations":[]})
            check(event["spindle_speed_rpm"],entry["rpm"],"constant spindle speed for the tool-life scenario")
            entry["durations"].append(dt)
    check(stock,program["finalHeights"],"final stock grid")
    totals={"time":math.fsum(time),"energyKWh":None if None in energy else math.fsum(energy),
            "removedMm3":math.fsum(volumes),"chipMassKg":math.fsum(volumes)*inputs["densityKgM3"]*1e-9}
    for key,value in totals.items():
        check(program[key],value,key)
    wear=[]
    calibration=inputs.get("taylor")
    for tool in program["wear"]:
        group=cut_seconds.get(tool["toolId"])
        if group is None or calibration is None or calibration["replacementIdr"] is None:
            wear.append(None)
            continue
        speed=math.pi*tool_definitions[tool["toolId"]]*group["rpm"]/1000
        life=(calibration["constant"]/speed)**(1/calibration["exponent"])
        cost=math.fsum(group["durations"])/(60*life)*calibration["replacementIdr"]
        check(tool["estimate"]["costIdr"],cost,"Taylor cost per tool")
        wear.append(cost)
    return {**totals,"wearIdr":None if None in wear else math.fsum(wear)}


def known_sum(*values):
    return None if None in values else math.fsum(values)


def audit_cnc(report,display):
    definitions={tool["id"]:tool["diameterMm"] for tool in report["toolDefinitions"]}
    runs={name:cnc_program(report[name],report["inputs"],definitions) for name in ("baseline","optimized")}
    run=runs[report["batchProgram"]]
    a=report["batchInputs"]
    time=known_sum(run["time"]*a["attempts"],a["setupSeconds"],a["reworkSeconds"])
    energy=known_sum(None if run["energyKWh"] is None else run["energyKWh"]*a["attempts"],
                     a["setupEnergyKWh"],a["reworkEnergyKWh"])
    rate=a["electricityIdrKWh"]
    costs={"electricity":None if energy is None or rate is None else energy*rate,
           "tooling":None if run["wearIdr"] is None else run["wearIdr"]*a["attempts"],
           "material":a["materialIdr"],"labor":a["laborIdr"],"rework":a["reworkIdr"],"setup":a["setupIdr"]}
    cost=known_sum(*costs.values())
    specific=energy/a["accepted"] if energy is not None and a["accepted"] else None
    for field,expected in {"timeSeconds":time,"energyKWh":energy,"costIdr":cost,"secKWh":specific}.items():
        check(report["batchResult"][field],expected,field)
    for field,expected in costs.items():
        check(report["batchResult"]["costBreakdownIdr"][field],expected,field)
    if display:
        for label,expected,digits in [("Batch time · s",time,2),("Batch electricity · kWh",energy,5),
                ("Electricity per accepted part · kWh",specific,5),("Batch cost",cost,0)]:
            display_values(display[label],expected,digits,display["decimalSeparator"])
    return {"runs":runs,"attempts":a["attempts"],"accepted":a["accepted"],"batchSeconds":time,
            "batchKWh":energy,"specificKWh":specific,"batchCostIdr":cost,"costBreakdownIdr":costs}


def audit_manufacturing(data):
    report,display=data["report"],data["display"]
    costs=report["electricityCost"]
    stock=report["initialStock"]
    gross=stock["width"]*stock["depth"]*stock["height"]
    accepted=report["audit"]["inputs"]["acceptedParts"]
    records=[]
    for name,metrics in zip(("baseline","candidate"),report["metrics"],strict=True):
        run=report[name]
        events=run["events"]
        elapsed=clock(events,"t0_s","t1_s")
        seconds=math.fsum(elapsed)
        kwh=math.fsum(dt*event["powerKw"]/3600 for dt,event in zip(elapsed,events))
        volume=math.fsum(event["removedMm3"] for event in events)
        check(run["operations"][-1]["stockAfterMm3"],gross-volume,"final stock inventory")
        money=kwh*costs["ratePerKWh"]
        check(costs[name],money,"CAPP cycle electricity cost")
        specific=kwh/accepted if accepted else None
        for key,value in {"cycle":seconds,"energy":kwh,"removed":volume,"specific":specific}.items():
            check(metrics[key]["value"],value,key)
        records.append({"run":name,"seconds":seconds,"kWh":kwh,"removedMm3":volume,"electricityIdr":money,"specificKWh":specific})
    for label,key,digits in [("Cycle time","seconds",2),("Electricity","kWh",4),("Removed stock","removedMm3",2),
            ("Specific energy","specificKWh",4),("Cycle electricity cost","electricityIdr",0)]:
        for text,record in zip(display[label].split(" → "),records,strict=True):
            display_values(text,record[key],digits)
    return {"runs":records,"acceptedParts":accepted,"electricityIdrKWh":costs["ratePerKWh"]}


def assert_rejected(field,callback):
    try:
        callback()
    except AssertionError as error:
        assert field in str(error), error
    else:
        raise AssertionError(f"Changed {field} passed reconciliation.")


def negative_controls(folder):
    path=read(folder,"path-milling")
    path_display=read(folder,"path-milling.json.display")
    segment=path["eventSeries"]["original"]["segments"][0]
    segment["end_s"]+=.05
    assert_rejected("interval continuity",lambda:audit_path(path,path_display))
    segment["end_s"]=path["eventSeries"]["original"]["segments"][1]["start_s"]
    segment["power_kw"]+=.25
    assert_rejected("profile power",lambda:audit_path(path,path_display))

    cnc=read(folder,"cnc-batch")
    cnc["baseline"]["segments"][0]["removed_volume_mm3"]+=1
    assert_rejected("CNC event stock removal",lambda:audit_cnc(cnc,None))
    manufacturing=read(folder,"manufacturing-di01")
    manufacturing["report"]["electricityCost"]["baseline"]+=1
    assert_rejected("CAPP cycle electricity cost",lambda:audit_manufacturing(manufacturing))


def audit_build(folder):
    global CONTEXT
    results={}
    for name in ("path-milling","path-lathe","path-laser","path-weld","path-weld-jpy","path-zero-volume","path-laser-valve-off"):
        CONTEXT=f"{folder.name}/{name}"
        results[name]=audit_path(read(folder,name),read(folder,name+".json.display"))
    for name in ("cnc-batch","cnc-zero-accepted","cnc-unknown-rework","cnc-unknown-power"):
        CONTEXT=f"{folder.name}/{name}"
        display=None if name=="cnc-unknown-power" else read(folder,name+".json.display")
        results[name]=audit_cnc(read(folder,name),display)
    for name in ("manufacturing-di01","manufacturing-di12-accepted"):
        CONTEXT=f"{folder.name}/{name}"
        results[name]=audit_manufacturing(read(folder,name))
    CONTEXT=f"{folder.name}/manufacturing-laser"
    laser=read(folder,"manufacturing-laser")
    dt=clock(laser["events"],"t0_s","t1_s")
    gas=math.fsum(t*event["gasFlowNm3H"]/3600 for t,event in zip(dt,laser["events"]) if event["gasState"]=="on")
    check(laser["gas"],gas,"laser event gas Nm³")
    check(laser["utilization"],math.prod(laser["blank"])/math.prod(laser["stock"]),"sheet utilization proxy")
    results["manufacturing-laser"]={"gasNm3":gas,"seconds":math.fsum(dt)}
    CONTEXT=f"{folder.name}/path ZIP"
    plain=read(folder,"path-weld")
    events=plain.pop("eventSeries")
    with ZipFile(folder/"path-weld-audit.zip") as archive:
        for name,digest in json.loads(archive.read("manifest.json"))["sha256"].items():
            check(sha256(archive.read(name)).hexdigest(),digest,"ZIP member "+name)
        check(json.loads(archive.read("metrics.json")),plain,"ZIP metrics match plain report")
        for name,series in events.items():
            check(json.loads(archive.read("rmir-"+name+".json")),series,"ZIP events match plain report")
    check(results["path-weld-jpy"]["motion"],results["path-weld"]["motion"],"currency change preserves motion")
    idr_per_jpy=read(folder,"path-weld-jpy")["idrPerJpy"]
    check(results["path-weld-jpy"]["monthlySavings"]*idr_per_jpy,
          results["path-weld"]["monthlySavings"],"IDR/JPY conversion")
    CONTEXT=f"{folder.name}/negative controls"
    negative_controls(folder)
    return results


if __name__=="__main__":
    folders=[Path(location) for location in sys.argv[1:]]
    if not folders:
        raise SystemExit("Supply the offline and/or static browser evidence folders.")
    builds={folder.name:audit_build(folder) for folder in folders}
    if len(builds)>1:
        CONTEXT="cross-build"
        first,*other=builds.values()
        for report in other:
            check(report,first,"recomputed results match across builds")
    print(json.dumps({"scope":"Independent arithmetic from synthetic browser exports.",
                      "builds":list(builds),"comparisonChecks":CHECKS,
                      "casesPerBuild":len(next(iter(builds.values()))),
                      "negativeControlsPerBuild":["timestamp drift","power change","material volume change","cost change"],
                      "evidenceSha256ByBuild":{folder.name:{file.name:sha256(file.read_bytes()).hexdigest()
                          for file in sorted(folder.iterdir()) if file.suffix in (".json",".zip")} for folder in folders},
                      "results":next(iter(builds.values()))},indent=2,allow_nan=False))
