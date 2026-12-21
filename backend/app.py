from flask import Flask

app = Flask(__name__, static_folder="../frontend/dist", static_url_path="/")


@app.get("/api/ontology")
def get_ontology():
    pass


@app.get("/api/stats")
def get_stats():
    pass


@app.get("/api/incidents")
def get_incidents():
    pass


@app.post("/api/actions/move_worker")
def post_move_worker():
    pass


@app.post("/api/actions/log_incident")
def post_log_incident():
    pass


@app.post("/api/simulate")
def simulate():
    pass


@app.post("/api/reset")
def reset():
    pass
