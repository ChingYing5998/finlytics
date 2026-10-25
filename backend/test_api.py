import requests

url = "http://127.0.0.1:5000/predict"

# test_user = {
#     "Income": 5000,
#     "Desired_Savings": 500,
#     "Rent": 1500,
#     "Groceries": 500,
#     "Transport": 300,
#     "Utilities": 200,
#     "Entertainment": 300,
#     "Eating_Out": 200
# }


# test_user = {
#     "Income": 8000,
#     "Desired_Savings": 1500,
#     "Rent": 1800,
#     "Groceries": 600,
#     "Transport": 300,
#     "Utilities": 250,
#     "Entertainment": 150,
#     "Eating_Out": 100
# }

# test_user = {
#     "Income": 4000,
#     "Desired_Savings": 200,
#     "Rent": 1500,
#     "Groceries": 600,
#     "Transport": 400,
#     "Utilities": 250,
#     "Entertainment": 500,
#     "Eating_Out": 400
# }

test_user = {
    "Income": 6000,
    "Desired_Savings": 540,
    "Rent": 1500,
    "Groceries": 700,
    "Transport": 300,
    "Utilities": 250,
    "Entertainment": 300,
    "Eating_Out": 250
}

response = requests.post(
    url,
    json=test_user
)

print("Status Code:")
print(response.status_code)

print("\nResponse:")
print(response.json())