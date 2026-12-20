"""Independent examples for evidence-qualified contract arithmetic and cut-off dates."""
import copy
import unittest
from datetime import date

from workspace import activity_status, canonical_excerpt, empty, normalize_progress, resolve_clause_links, synchronize_claims, view_state


def faculty_state():
    state = empty()
    state["status_date"] = "2027-01-18"
    state["activities"] = [dict(
        id="bearing",code="A030",name="Bearing installation", current_start="2027-01-11",
        current_finish="2027-01-15", original_start="2027-01-11",original_finish="2027-01-15",
        dependencies=[],weight=1,quantity=8,unit="bearings",
    ),dict(id="deck",code="A040",name="Deck placement",current_start="2027-01-19",
        current_finish="2027-01-24",original_start="2027-01-19",original_finish="2027-01-24",
        dependencies=["A030"],weight=1,quantity=12,unit="segments")]
    state["clauses"] = [dict(id="ld",revision=1,reviewed=True,activity_code="A030",
        deadline="2027-01-15",qualifying_days=0,daily_rate=50000,cap=500000,
        calendar_basis="calendar_days",notice_days=None,currency="INR")]
    return state


def accept_progress(state, progress=50, work_date="2027-01-18"):
    key = str(len(state["updates"])+1)
    state["updates"].append(dict(id=key,activity_id="bearing",work_date=work_date,
                                progress=progress,file_ids=["proof"],submitter="Engineer"))
    state["reviews"].append(dict(id=key,update_id=key,activity_id="bearing",
        decision="accept",attachments=[dict(file_id="proof",decision="accept")],sequence=int(key)))


class ClaimReviewTests(unittest.TestCase):
    def test_source_whitespace_alignment_preserves_original_words(self):
        self.assertEqual(canonical_excerpt("INR 50,000\nper calendar day", "INR 50,000 per calendar day"),
                         "INR 50,000\nper calendar day")
        self.assertIsNone(canonical_excerpt("INR 50,000 per day","INR 500,000 per day"))

    def test_fraction_units_are_converted_explicitly(self):
        proposal={"progress_records":[dict(activity_code="A",progress=.5,progress_unit="fraction"),
                                      dict(activity_code="B",progress=.5,progress_unit="percent")]}
        normalize_progress(proposal)
        self.assertEqual(proposal["progress_records"][0]["progress"],50)
        self.assertEqual(proposal["progress_records"][1]["progress"],.5)

    def test_milestone_identity_uses_a_cited_schedule_mapping(self):
        proposal={"clauses":[dict(activity_code="M1",supporting_sources=[]),dict(activity_code="N/A")]}
        resolve_clause_links(proposal,[dict(code="A030",milestone_code="M1")],
            [dict(document_id="schedule",document_version="B01",page=1,
                  original="A030 is contract milestone M1, due 15 January 2027.")])
        self.assertEqual(proposal["clauses"][0]["activity_code"],"A030")
        self.assertIn("A030",proposal["clauses"][0]["supporting_sources"][0]["excerpt"])
        self.assertEqual(proposal["clauses"][1]["activity_code"],"")

    def test_ambiguous_milestone_is_left_for_review(self):
        proposal={"clauses":[dict(activity_code="M1")]}
        resolve_clause_links(proposal,[dict(code="A",milestone_code="M1"),dict(code="B",milestone_code="M1")],[])
        self.assertEqual(proposal["clauses"][0]["activity_code"],"M1")

    def test_missing_proof_does_not_establish_amount(self):
        state = faculty_state()
        synchronize_claims(state,date(2027,1,18))
        self.assertIsNone(state["claims"][0]["indicative_amount"])
        self.assertFalse(state["claims"][0]["period_confirmed"])
        self.assertEqual(activity_status(state,state["activities"][0],date(2027,1,18))["status"],
                         "Overdue, evidence missing")

    def test_accepted_partial_proof_establishes_three_days(self):
        state = faculty_state()
        accept_progress(state)
        synchronize_claims(state,date(2027,1,18))
        claim = state["claims"][0]
        self.assertEqual(claim["raw_delay_days"],3)
        self.assertEqual(claim["indicative_amount"],150000)
        self.assertEqual(activity_status(state,state["activities"][0],date(2027,1,18))["status"],"Confirmed delay")
        self.assertIn("blocked by A030",activity_status(state,state["activities"][1],date(2027,1,18))["status"])

    def test_charge_period_stops_at_latest_verified_observation(self):
        state = faculty_state()
        accept_progress(state)
        synchronize_claims(state,date(2027,1,20))
        self.assertEqual(state["claims"][0]["assessed_through"],"2027-01-18")
        self.assertEqual(state["claims"][0]["indicative_amount"],150000)
        accept_progress(state,50,"2027-01-20")
        synchronize_claims(state,date(2027,1,20))
        self.assertEqual(state["claims"][0]["indicative_amount"],250000)
        self.assertEqual(len(state["claims"]),1)
        self.assertEqual(len(state["claims"][0]["calculation_history"]),1)

    def test_cap_and_excluded_qualifying_days(self):
        state = faculty_state()
        state["clauses"][0]["qualifying_days"] = 2
        accept_progress(state,50,"2027-01-18")
        synchronize_claims(state,date(2027,1,18))
        self.assertEqual(state["claims"][0]["indicative_amount"],50000)
        accept_progress(state,50,"2027-02-01")
        synchronize_claims(state,date(2027,2,1))
        self.assertEqual(state["claims"][0]["indicative_amount"],500000)

    def test_missing_calendar_or_rate_stays_unassessed(self):
        for key,value in (("calendar_basis","unconfirmed"),("daily_rate",None),("cap",None)):
            state=faculty_state()
            state["clauses"][0][key]=value
            accept_progress(state)
            synchronize_claims(state,date(2027,1,18))
            self.assertIsNone(state["claims"][0]["indicative_amount"])

    def test_ontime_completion_resolves_earlier_evidence_gap(self):
        state=faculty_state()
        synchronize_claims(state,date(2027,1,18))
        accept_progress(state,100,"2027-01-15")
        synchronize_claims(state,date(2027,1,18))
        self.assertTrue(state["claims"][0]["trigger_resolved"])
        self.assertEqual(state["claims"][0]["deviation_days"],0)
        self.assertIsNone(state["claims"][0]["indicative_amount"])

    def test_extension_keeps_one_item_with_calculation_history(self):
        state=faculty_state()
        accept_progress(state)
        synchronize_claims(state,date(2027,1,18))
        state["clauses"][0].update(deadline="2027-01-20",revision=2)
        synchronize_claims(state,date(2027,1,18))
        self.assertTrue(state["claims"][0]["trigger_resolved"])
        self.assertEqual(state["claims"][0]["calculation_history"][0]["indicative_amount"],150000)
        before=copy.deepcopy(state)
        synchronize_claims(state,date(2027,1,18))
        self.assertEqual(state,before)

    def test_notice_offset_is_separate_from_damages(self):
        state=faculty_state()
        state["clauses"].append(dict(state["clauses"][0],id="notice",notice_days=3,daily_rate=None,cap=None))
        accept_progress(state)
        synchronize_claims(state,date(2027,1,18))
        notice=next(c for c in state["claims"] if c["clause_id"]=="notice")
        damages=next(c for c in state["claims"] if c["clause_id"]=="ld")
        self.assertEqual(notice["notice_due"],"2027-01-18")
        self.assertIsNone(notice["indicative_amount"])
        self.assertIsNone(damages["notice_due"])

    def test_reporting_snapshot_filters_future_work(self):
        state=faculty_state()
        accept_progress(state,100,"2027-01-20")
        view=view_state(state,1)
        self.assertEqual(view["as_of_date"],"2027-01-18")
        self.assertEqual(view["activities"][0]["progress"],0)


if __name__=="__main__":
    unittest.main()
